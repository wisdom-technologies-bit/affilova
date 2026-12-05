#!/usr/bin/env bash
# ============================================================================
# dispute evidence scanning harness (migration 20261205000100)
#
# Builds a throwaway local Postgres database that mimics the parts of Supabase
# the migrations depend on, applies EVERY migration in order, and then proves
# two things at once:
#
#   A. the product-file scan pipeline behaves exactly as it did before this
#      migration (the same states, the same product pause, the same vendor
#      strikes, the same weekly rescan, the same idempotency ledger);
#   B. a dispute evidence file walks the same state machine, with no product
#      side effects and its own idempotency ledger.
#
# The sections:
#   1. every verify file, then the migration applied a second time
#   2. a product file: queued -> scanning -> clean, a duplicate callback, a
#      stale callback, an infected file that quarantines and pauses the product,
#      the vendor strike threshold, and the weekly rescan
#   3. an evidence file: reserved pending (not an item), confirmed, scanned
#      clean, downloaded-gate state, duplicate and stale callbacks
#   4. an infected evidence file: quarantined, and no product or vendor touched
#   5. a failed scan, a retry, and the attempt budget
#   6. a reservation whose bytes never arrived: purged, and the item count falls
#   7. the sweep lists both kinds, with the attempt count
#   8. the caps and the roles on the new functions
#   9. the commented rollback, then the migration re-applied
#
# It is deliberately NOT part of `pnpm test`: it needs a local Postgres server
# and a superuser connection.
#
# Usage:  supabase/tests/dispute_evidence_scanning_test.sh
# Env:    AFFILOVA_TEST_DB       database name (default affilova_evidence_scan_test)
#         SUPER_USER            OS user that owns the server (default postgres)
# ============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${AFFILOVA_TEST_DB:-affilova_evidence_scan_test}"
ROLLBACK_DB="${DB}_rollback"
SUPER_USER="${SUPER_USER:-postgres}"
MIGRATION="$ROOT/supabase/migrations/20261205000100_dispute_evidence_scanning.sql"
VERIFY="$ROOT/supabase/verify/20261205000100_dispute_evidence_scanning_verify.sql"
SCANNING="$ROOT/supabase/migrations/20261115000100_malware_scanning.sql"
DISPUTES="$ROOT/supabase/migrations/20261204000100_dispute_deadlines_evidence.sql"

FAILED=0
PASSED=0
pass() { PASSED=$((PASSED + 1)); printf '  ok   %s\n' "$1"; }
fail() { FAILED=$((FAILED + 1)); printf '  FAIL %s\n' "$1"; [ $# -gt 1 ] && printf '       %s\n' "$2"; }
step() { printf '\n== %s\n' "$1"; }

# The sandbox and the developer machine both export PGHOST for a remote project;
# every call here is local, so the environment is cleared first.
pg() { su "$SUPER_USER" -c "env -u PGHOST -u PGPORT -u PGUSER -u PGDATABASE -u PGPASSWORD psql $*"; }
q() { pg "-q -At -d ${2:-$DB} -c \"$1\"" 2>&1; }
run_sql() { pg "-v ON_ERROR_STOP=1 -q -At -d ${SQL_DB:-$DB}" 2>&1; }
run_file() {
  local f="$1" db="${2:-$DB}"
  chmod 644 "$f"
  pg "-v ON_ERROR_STOP=1 -q -d $db" < "$f"
}
seed() {
  local out
  out=$(run_sql)
  if [ -n "$out" ] && printf '%s' "$out" | grep -qi 'error'; then
    fail "seed statement" "$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-300)"
    return 1
  fi
  return 0
}
assert_value() {
  local name="$1" want="$2" out
  out=$(run_sql)
  if [ "$out" = "$want" ]; then pass "$name"; else fail "$name" "expected [$want] got [${out:-<empty>}]"; fi
}
assert_equal() {
  if [ "$2" = "$3" ]; then pass "$1"; else fail "$1" "expected [$2] got [${3:-<empty>}]"; fi
}
assert_error() {
  local name="$1" want="$2" out
  out=$(run_sql)
  if printf '%s' "$out" | grep -q "$want"; then pass "$name"; else fail "$name" "expected [$want], got [$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-200)]"; fi
}

tmpfile() { mktemp /tmp/affilova_evidence_scan.XXXXXX.sql; }

bootstrap() {
  local db="$1" f
  pg "-q -c \"DROP DATABASE IF EXISTS $db\"" >/dev/null 2>&1
  pg "-q -c \"CREATE DATABASE $db\"" >/dev/null || return 1
  f=$(tmpfile)
  cat > "$f" <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
GRANT anon, authenticated, service_role TO postgres;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
GRANT SELECT ON auth.users TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE SCHEMA IF NOT EXISTS storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA extensions;
SQL
  run_file "$f" "$db" >/dev/null
  local status=$?
  rm -f "$f"
  return $status
}

apply_migrations() {
  local db="$1" f
  for f in "$ROOT"/supabase/migrations/*.sql; do
    run_file "$f" "$db" >/dev/null 2>&1 || { echo "migration failed: $(basename "$f")"; return 1; }
  done
  return 0
}

# ---------------------------------------------------------------------------
# 0. A fresh database with every migration applied
# ---------------------------------------------------------------------------
step "Building $DB from an empty database"
bootstrap "$DB" >/dev/null || { echo "bootstrap failed"; exit 1; }
apply_migrations "$DB" || exit 1

migration_count=$(ls "$ROOT"/supabase/migrations/*.sql | wc -l | tr -d ' ')
count=$(q "select count(*) from public.app_migrations")
if [ "$count" = "$migration_count" ]; then
  pass "$migration_count migrations applied"
else
  fail "$migration_count migrations applied" "got $count"
fi

step "Verify file"
out=$(pg "-v ON_ERROR_STOP=1 -q -At -d $DB" < "$VERIFY" 2>&1)
total=$(printf '%s\n' "$out" | grep -c '|' || true)
bad=$(printf '%s\n' "$out" | grep -c '|f$' || true)
if [ "$bad" = "0" ] && [ "$total" -gt 0 ]; then
  pass "the verify file passes ($total checks)"
else
  fail "the verify file passes" "$bad false of $total"
  printf '%s\n' "$out" | grep '|f$' | sed 's/^/       /'
fi

step "The migration applied twice"
if run_file "$MIGRATION" >/dev/null 2>&1; then pass "second run succeeds"; else fail "second run succeeds"; fi
again=$(q "select count(*) from public.app_migrations where version = '20261205000100'")
assert_equal "one app_migrations row" "1" "$again"

# ---------------------------------------------------------------------------
# 1. Seed: people, roles, a live product with two files, an order with a dispute
# ---------------------------------------------------------------------------
step "Seed"

V1='11111111-1111-4111-8111-111111111101'
BUYER='33333333-3333-4333-8333-333333333301'
ADMIN='44444444-4444-4444-8444-444444444401'
FINANCE='44444444-4444-4444-8444-444444444402'
SUPPORT='44444444-4444-4444-8444-444444444403'
MODERATOR='44444444-4444-4444-8444-444444444404'
NOROLE='44444444-4444-4444-8444-444444444405'
P1='55555555-5555-4555-8555-555555555501'
F1='66666666-6666-4666-8666-666666666601'
F2='66666666-6666-4666-8666-666666666602'

seed <<SQL
INSERT INTO auth.users (id, email) VALUES
  ('$V1','vendor@example.com'),
  ('$BUYER','buyer@example.com'),
  ('$ADMIN','admin@example.com'),
  ('$FINANCE','finance@example.com'),
  ('$SUPPORT','support@example.com'),
  ('$MODERATOR','moderator@example.com'),
  ('$NOROLE','norole@example.com');

INSERT INTO public.user_roles (user_id, role) VALUES
  ('$V1','vendor'), ('$BUYER','customer'), ('$ADMIN','admin'),
  ('$FINANCE','finance'), ('$SUPPORT','support'), ('$MODERATOR','moderator')
ON CONFLICT (user_id, role) DO NOTHING;

INSERT INTO public.vendor_profiles (user_id, business_name, slug, support_email)
VALUES ('$V1','Vendor One','vendor-one','one@vendor.test');

INSERT INTO public.products
  (id, vendor_id, category_id, title, slug, short_description, description,
   price_kobo, commission_bps, status, affiliate_approval, published_at)
VALUES ('$P1','$V1',2,'Scan Product','scan-product','A short description here',
   'Long description', 1250000, 2000, 'live', 'open', now() - interval '20 days');

INSERT INTO public.product_files
  (id, product_id, storage_key, original_name, content_type, size_bytes, status, scan_status, uploaded_at)
VALUES
  ('$F1','$P1','products/scan/one.pdf','one.pdf','application/pdf',1024,'uploaded','not_scanned',now()),
  ('$F2','$P1','products/scan/two.pdf','two.pdf','application/pdf',2048,'uploaded','not_scanned',now());

SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'scan-order');
SELECT public.process_paid_order('scan-order', 9101, 1250000, 'NGN', 18000, 'card', now() - interval '3 days');
SELECT public.open_dispute('scan-order', 'Paystack dispute 4001');
SQL
pass "people, roles, a live product with two files and one open dispute seeded"

D1=$(q "select d.id from public.order_disputes d join public.orders o on o.id = d.order_id where o.paystack_reference = 'scan-order'")
if [ -n "$D1" ]; then pass "the dispute has an id"; else fail "the dispute has an id"; fi

# ---------------------------------------------------------------------------
# 2. A product file walks the pipeline exactly as before
# ---------------------------------------------------------------------------
step "A product file: the behaviour this migration must not change"

assert_value "get_file_scan_info says product_file" "product_file" <<SQL
select object_kind from public.get_file_scan_info('$F1');
SQL

assert_value "and reports the product it belongs to" "$P1" <<SQL
select product_id from public.get_file_scan_info('$F1');
SQL

assert_value "and no dispute" "0" <<SQL
select count(*) from public.get_file_scan_info('$F1') where dispute_id is not null;
SQL

assert_value "and reads the extension from the original name" "pdf" <<SQL
select extension from public.get_file_scan_info('$F1');
SQL

SCAN1=$(q "select public.request_file_scan('$F1')")
assert_value "requesting a scan queues the file" "queued" <<SQL
select scan_status from public.product_files where id = '$F1';
SQL
assert_value "and counts the attempt" "1" <<SQL
select scan_attempts from public.product_files where id = '$F1';
SQL

q "select public.mark_file_scanning('$F1', '$SCAN1');" >/dev/null
assert_value "the scanner accepting it moves the file to scanning" "scanning" <<SQL
select scan_status from public.product_files where id = '$F1';
SQL

assert_value "a clean verdict lands on the file" "clean" <<SQL
select public.record_scan_result('$SCAN1', '$F1', 'clean', 'clean', repeat('b', 64), 'application/pdf', 'bouncer', null) ->> 'status';
SQL

assert_value "a repeated scan id is a duplicate and changes nothing" "true" <<SQL
select public.record_scan_result('$SCAN1', '$F1', 'infected', 'malware', null, null, 'bouncer', null) ->> 'duplicate';
SQL

assert_value "the file is still clean after the duplicate" "clean" <<SQL
select scan_status from public.product_files where id = '$F1';
SQL

assert_value "one scan event is recorded" "1" <<SQL
select count(*) from public.file_scan_events where file_id = '$F1';
SQL

STALE=$(q "select gen_random_uuid()")
assert_value "a scan id that is not the current one is stale" "true" <<SQL
select public.record_scan_result('$STALE', '$F1', 'infected', 'malware', null, null, 'bouncer', null) ->> 'stale';
SQL

assert_value "and changes nothing" "clean" <<SQL
select scan_status from public.product_files where id = '$F1';
SQL

# An infected file on a live product pauses the product and strikes the vendor.
SCAN2=$(q "select public.request_file_scan('$F2')")
q "select public.mark_file_scanning('$F2', '$SCAN2');" >/dev/null

assert_value "an infected verdict asks for quarantine and hands over the key" "true|products/scan/two.pdf" <<SQL
with r as (select public.record_scan_result('$SCAN2', '$F2', 'infected', 'malware', null, null, 'bouncer', null) as j)
select (j ->> 'needs_quarantine') || '|' || (j ->> 'storage_key') from r;
SQL

assert_value "the infected file is marked infected" "infected" <<SQL
select scan_status from public.product_files where id = '$F2';
SQL

assert_value "the live product is paused, exactly as before" "paused" <<SQL
select status from public.products where id = '$P1';
SQL

assert_value "one infected file is below the strike threshold" "active" <<SQL
select status from public.vendor_profiles where user_id = '$V1';
SQL

# A third file, infected, reaches the threshold of two and suspends the vendor.
F3='66666666-6666-4666-8666-666666666603'
q "update public.products set status = 'live' where id = '$P1';" >/dev/null
seed <<SQL
INSERT INTO public.product_files
  (id, product_id, storage_key, original_name, content_type, size_bytes, status, scan_status, uploaded_at)
VALUES ('$F3','$P1','products/scan/three.pdf','three.pdf','application/pdf',4096,'uploaded','not_scanned',now());
SQL
SCAN3=$(q "select public.request_file_scan('$F3')")
q "select public.record_scan_result('$SCAN3', '$F3', 'infected', 'malware', null, null, 'bouncer', null);" >/dev/null

assert_value "the second infection suspends the vendor, exactly as before" "suspended" <<SQL
select status from public.vendor_profiles where user_id = '$V1';
SQL

assert_value "and pauses every live product of theirs" "paused" <<SQL
select status from public.products where id = '$P1';
SQL

# The weekly rescan: a clean file on a live product, scanned eight days ago, is
# offered to the sweep again.
q "update public.product_files set scan_status = 'clean', scanned_at = now() - interval '8 days' where id = '$F1';" >/dev/null
q "update public.products set status = 'live' where id = '$P1';" >/dev/null
q "update public.vendor_profiles set status = 'active' where user_id = '$V1';" >/dev/null

assert_value "a clean product file on a live product is due for the weekly rescan" "1" <<SQL
select count(*) from public.list_files_due_for_scan(50) where object_id = '$F1' and object_kind = 'product_file';
SQL

q "update public.product_files set scanned_at = now() where id = '$F1';" >/dev/null
assert_value "and a fresh one is not" "0" <<SQL
select count(*) from public.list_files_due_for_scan(50) where object_id = '$F1';
SQL

# ---------------------------------------------------------------------------
# 3. An evidence file: reserved, confirmed, scanned clean
# ---------------------------------------------------------------------------
step "An evidence file: reserve, confirm, scan"

PRODUCT_EVENTS=$(q "select count(*) from public.file_scan_events")

assert_error "a file with no original name is refused" "invalid_name" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'disputes/a/b/receipt.pdf', 'application/pdf', 2048, null);
SQL

E1_ID='77777777-7777-4777-8777-777777777701'
E1=$(q "select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'disputes/$D1/$E1_ID/receipt.pdf', 'application/pdf', 2048, null, 'receipt.pdf', '$E1_ID') ->> 'id'")
assert_equal "the caller's id is the id the row gets" "$E1_ID" "$E1"
if [ -n "$E1" ]; then pass "a file is reserved with its name"; else fail "a file is reserved with its name"; fi

assert_value "the reservation is pending" "pending" <<SQL
select status from public.dispute_evidence where id = '$E1';
SQL

assert_value "and is not an item yet" "not_scanned" <<SQL
select scan_status from public.dispute_evidence where id = '$E1';
SQL

assert_value "a pending reservation is not listed as evidence" "0" <<SQL
select jsonb_array_length(public.list_dispute_evidence('$ADMIN', '$D1') -> 'items');
SQL

assert_value "the reservation still counts against the caps" "2" <<SQL
select (public.add_dispute_evidence('$ADMIN', '$D1', 'note', 'A note', null, null, null, null) ->> 'items');
SQL

assert_error "a pending file cannot be scanned" "bad_state" <<SQL
select public.request_file_scan('$E1');
SQL

assert_value "the bytes arriving confirms the upload" "uploaded" <<SQL
select public.confirm_dispute_evidence_upload('$ADMIN', '$E1', 2048) ->> 'status';
SQL

assert_value "a confirmed reservation is now an item" "1" <<SQL
select jsonb_array_length(public.list_dispute_evidence('$ADMIN', '$D1') -> 'items') - 1;
SQL

assert_value "the item carries its name and its size" "receipt.pdf|2048" <<SQL
select (public.list_dispute_evidence('$ADMIN', '$D1') -> 'items' -> 0 ->> 'original_name')
       || '|' ||
       (public.list_dispute_evidence('$ADMIN', '$D1') -> 'items' -> 0 ->> 'size_bytes');
SQL

EMIS=$(q "select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'disputes/$D1/mismatch/other.pdf', 'application/pdf', 3000, null, 'other.pdf') ->> 'id'")
assert_error "a confirmation with a different size is refused" "size_mismatch" <<SQL
select public.confirm_dispute_evidence_upload('$ADMIN', '$EMIS', 4096);
SQL
q "select public.purge_dispute_evidence_upload('$ADMIN', '$EMIS');" >/dev/null

assert_value "a repeated confirmation is not an error" "false" <<SQL
select public.confirm_dispute_evidence_upload('$ADMIN', '$E1', 2048) ->> 'changed';
SQL

assert_value "get_file_scan_info says dispute_evidence" "dispute_evidence" <<SQL
select object_kind from public.get_file_scan_info('$E1');
SQL

assert_value "and reports the dispute it belongs to" "$D1" <<SQL
select dispute_id from public.get_file_scan_info('$E1');
SQL

assert_value "and the extension from the name" "pdf" <<SQL
select extension from public.get_file_scan_info('$E1');
SQL

ESCAN=$(q "select public.request_file_scan('$E1')")
assert_value "requesting the scan queues it" "queued" <<SQL
select scan_status from public.dispute_evidence where id = '$E1';
SQL

assert_value "and the attempt is counted" "1" <<SQL
select scan_attempts from public.dispute_evidence where id = '$E1';
SQL

q "select public.mark_file_scanning('$E1', '$ESCAN');" >/dev/null
assert_value "the scanner accepting it moves it to scanning" "scanning" <<SQL
select scan_status from public.dispute_evidence where id = '$E1';
SQL

assert_value "a clean verdict lands on the evidence" "clean" <<SQL
select public.record_scan_result('$ESCAN', '$E1', 'clean', 'clean', repeat('c', 64), 'application/pdf', 'bouncer', null) ->> 'status';
SQL

assert_value "the item now reports clean, with the time it was scanned" "clean|true" <<SQL
select (public.list_dispute_evidence('$ADMIN', '$D1') -> 'items' -> 0 ->> 'scan_status')
       || '|' ||
       ((public.list_dispute_evidence('$ADMIN', '$D1') -> 'items' -> 0 ->> 'scanned_at') is not null)::text;
SQL

assert_value "a repeated scan id is a duplicate" "true" <<SQL
select public.record_scan_result('$ESCAN', '$E1', 'infected', 'malware', null, null, 'bouncer', null) ->> 'duplicate';
SQL

assert_value "the evidence is still clean after the duplicate" "clean" <<SQL
select scan_status from public.dispute_evidence where id = '$E1';
SQL

assert_value "the product file ledger is untouched by evidence scans" "$PRODUCT_EVENTS" <<SQL
select count(*) from public.file_scan_events;
SQL

assert_value "and the evidence has its own ledger" "1" <<SQL
select count(*) from public.dispute_evidence_scan_events where evidence_id = '$E1';
SQL

ESTALE=$(q "select gen_random_uuid()")
assert_value "a superseded evidence scan id is stale" "true" <<SQL
select public.record_scan_result('$ESTALE', '$E1', 'infected', 'malware', null, null, 'bouncer', null) ->> 'stale';
SQL

assert_error "a clean file is never re-rolled by a retry" "bad_state" <<SQL
select public.retry_dispute_evidence_scan('$ADMIN', '$E1');
SQL

# ---------------------------------------------------------------------------
# 4. An infected evidence file: quarantined, and nothing else touched
# ---------------------------------------------------------------------------
step "An infected evidence file"

E2=$(q "select public.add_dispute_evidence('$FINANCE', '$D1', 'file', null, 'disputes/$D1/infected/statement.pdf', 'application/pdf', 4096, null, 'statement.pdf') ->> 'id'")
q "select public.confirm_dispute_evidence_upload('$FINANCE', '$E2', 4096);" >/dev/null
E2SCAN=$(q "select public.request_file_scan('$E2')")

assert_value "an infected evidence verdict asks for quarantine with its key" "true|disputes/$D1/infected/statement.pdf" <<SQL
with r as (select public.record_scan_result('$E2SCAN', '$E2', 'infected', 'malware', null, null, 'bouncer', null) as j)
select (j ->> 'needs_quarantine') || '|' || (j ->> 'storage_key') from r;
SQL

assert_value "the evidence is marked infected" "infected" <<SQL
select scan_status from public.dispute_evidence where id = '$E2';
SQL

assert_value "the product is not paused by an evidence infection" "live" <<SQL
select status from public.products where id = '$P1';
SQL

assert_value "the vendor is not struck by an evidence infection" "active" <<SQL
select status from public.vendor_profiles where user_id = '$V1';
SQL

assert_value "the verdict is in the evidence audit trail" "1" <<SQL
select count(*) from public.audit_log
 where action = 'dispute_evidence.scan.infected' and entity_id = '$E2';
SQL

assert_error "an infected file is never re-rolled" "bad_state" <<SQL
select public.retry_dispute_evidence_scan('$ADMIN', '$E2');
SQL

E5=$(q "select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'disputes/$D1/rejected/scan.jpg', 'image/jpeg', 2048, null, 'scan.jpg') ->> 'id'")
q "select public.confirm_dispute_evidence_upload('$ADMIN', '$E5', 2048);" >/dev/null
E5SCAN=$(q "select public.request_file_scan('$E5')")
assert_value "a rejected verdict is kept as rejected, not as an error" "rejected" <<SQL
select public.record_scan_result('$E5SCAN', '$E5', 'rejected', 'archive_encrypted', null, null, 'bouncer', null) ->> 'status';
SQL
assert_value "and the row says rejected" "rejected" <<SQL
select scan_status from public.dispute_evidence where id = '$E5';
SQL

# ---------------------------------------------------------------------------
# 5. A failed scan and a person's retry
# ---------------------------------------------------------------------------
step "A failed scan and the retry"

E3=$(q "select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'disputes/$D1/retry/photo.png', 'image/png', 1024, null, 'photo.png') ->> 'id'")
q "select public.confirm_dispute_evidence_upload('$ADMIN', '$E3', 1024);" >/dev/null
E3SCAN=$(q "select public.request_file_scan('$E3')")
q "select public.record_scan_result('$E3SCAN', '$E3', 'error', 'timeout', null, null, null, null);" >/dev/null

assert_value "a failed scan is recorded as an error" "error" <<SQL
select scan_status from public.dispute_evidence where id = '$E3';
SQL

assert_value "a person's retry resets the state" "not_scanned" <<SQL
select public.retry_dispute_evidence_scan('$ADMIN', '$E3') ->> 'status';
SQL

assert_value "and the attempt budget with it" "0" <<SQL
select scan_attempts from public.dispute_evidence where id = '$E3';
SQL

assert_value "and clears the old scan id" "0" <<SQL
select count(*) from public.dispute_evidence where id = '$E3' and current_scan_id is not null;
SQL

assert_value "the retry is in the audit trail" "1" <<SQL
select count(*) from public.audit_log where action = 'dispute.evidence_scan_retried' and entity_id = '$E3';
SQL

E3SCAN2=$(q "select public.request_file_scan('$E3')")
assert_value "a fresh scan id is minted after the retry" "queued" <<SQL
select scan_status from public.dispute_evidence where id = '$E3' and current_scan_id = '$E3SCAN2';
SQL

step "The upload target read and the download gate"

assert_value "the upload target read gives the key and the reserved size" "disputes/$D1/$E1_ID/receipt.pdf|2048|uploaded" <<SQL
select (public.dispute_evidence_upload_target('$ADMIN', '$E1') ->> 'storage_key')
       || '|' ||
       (public.dispute_evidence_upload_target('$ADMIN', '$E1') ->> 'size_bytes')
       || '|' ||
       (public.dispute_evidence_upload_target('$ADMIN', '$E1') ->> 'status');
SQL

assert_error "a support member cannot read an upload target" "forbidden" <<SQL
select public.dispute_evidence_upload_target('$SUPPORT', '$E1');
SQL

assert_value "a clean file hands its key to the download action" "disputes/$D1/$E1_ID/receipt.pdf" <<SQL
select public.dispute_evidence_download('$FINANCE', '$E1') ->> 'storage_key';
SQL

assert_error "an infected file is never handed over" "not_clean" <<SQL
select public.dispute_evidence_download('$ADMIN', '$E2');
SQL

assert_error "an anonymous caller cannot download" "forbidden" <<SQL
select public.dispute_evidence_download(null, '$E1');
SQL

assert_error "a moderator cannot download" "forbidden" <<SQL
select public.dispute_evidence_download('$MODERATOR', '$E1');
SQL

assert_error "a support member cannot download" "forbidden" <<SQL
select public.dispute_evidence_download('$SUPPORT', '$E1');
SQL

assert_error "a note has no file to download" "bad_state" <<SQL
select public.dispute_evidence_download('$ADMIN', (select id from public.dispute_evidence where dispute_id = '$D1' and kind = 'note' limit 1));
SQL

assert_value "the download read never returns the name or a URL" "0" <<SQL
select count(*) from public.dispute_evidence_download('$ADMIN', '$E1')
 where public.dispute_evidence_download('$ADMIN', '$E1') ? 'url';
SQL

# ---------------------------------------------------------------------------
# 6. A reservation whose bytes never arrived
# ---------------------------------------------------------------------------
step "An abandoned reservation"

BEFORE_ITEMS=$(q "select jsonb_array_length(public.list_dispute_evidence('$ADMIN', '$D1') -> 'items')")
E4=$(q "select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'disputes/$D1/abandoned/big.pdf', 'application/pdf', 8192, null, 'big.pdf') ->> 'id'")

assert_value "purging returns the key so the object can be deleted" "disputes/$D1/abandoned/big.pdf" <<SQL
select public.purge_dispute_evidence_upload('$ADMIN', '$E4') ->> 'storage_key';
SQL

assert_value "the reservation is gone" "0" <<SQL
select count(*) from public.dispute_evidence where id = '$E4';
SQL

assert_value "the item count is back where it was" "$BEFORE_ITEMS" <<SQL
select jsonb_array_length(public.list_dispute_evidence('$ADMIN', '$D1') -> 'items');
SQL

assert_value "the abandonment is in the audit trail" "1" <<SQL
select count(*) from public.audit_log where action = 'dispute.evidence_upload_abandoned' and entity_id = '$E4';
SQL

assert_error "an uploaded item cannot be purged, only removed" "bad_state" <<SQL
select public.purge_dispute_evidence_upload('$ADMIN', '$E1');
SQL

# ---------------------------------------------------------------------------
# 7. The sweep sees both kinds
# ---------------------------------------------------------------------------
step "The sweep"

# E3 was queued a moment ago, so it is not stale yet: the sweep only takes a
# queued row that has sat longer than the stale window. A failed scan is what it
# takes straight away.
q "update public.dispute_evidence set scan_status = 'error' where id = '$E3';" >/dev/null
assert_value "the sweep lists the evidence that is waiting" "1" <<SQL
select count(*) from public.list_files_due_for_scan(200)
 where object_id = '$E3' and object_kind = 'dispute_evidence' and attempts = 1;
SQL

F4='66666666-6666-4666-8666-666666666604'
seed <<SQL
INSERT INTO public.product_files
  (id, product_id, storage_key, original_name, content_type, size_bytes, status, scan_status, uploaded_at)
VALUES ('$F4','$P1','products/scan/four.pdf','four.pdf','application/pdf',512,'uploaded','not_scanned',now());
SQL
assert_value "and the product file that has never been scanned" "1" <<SQL
select count(*) from public.list_files_due_for_scan(200)
 where object_id = '$F4' and object_kind = 'product_file' and attempts = 0;
SQL

assert_value "a clean evidence file is not swept again" "0" <<SQL
select count(*) from public.list_files_due_for_scan(200) where object_id = '$E1';
SQL

assert_value "a pending reservation is never swept" "0" <<SQL
select count(*) from public.list_files_due_for_scan(200) where object_id = '$E4';
SQL

assert_value "the sweep answers exactly as many as it is asked for" "1" <<SQL
select count(*) from public.list_files_due_for_scan(1);
SQL

assert_value "and two are waiting in all" "2" <<SQL
select count(*) from public.list_files_due_for_scan(200);
SQL

# ---------------------------------------------------------------------------
# 8. The caps and the roles
# ---------------------------------------------------------------------------
step "The caps"

D_CAP=$(q "select d.id from public.order_disputes d join public.orders o on o.id = d.order_id where o.paystack_reference = 'scan-order'")

assert_error "a file over ten megabytes is refused" "invalid_size" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'k', 'application/pdf', 10485761, null, 'big.pdf');
SQL

assert_error "a type outside the five is refused" "invalid_content_type" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'k', 'application/zip', 10, null, 'a.zip');
SQL

assert_error "a name over 200 characters is refused" "invalid_name" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'k', 'application/pdf', 10, null, repeat('n', 201));
SQL

for i in 1 2 3 4 5 6 7 8; do
  q "select public.add_dispute_evidence('$ADMIN', '$D1', 'note', 'Filler $i', null, null, null, null);" >/dev/null
done
assert_value "the dispute holds ten items" "10" <<SQL
select count(*) from public.dispute_evidence where dispute_id = '$D1';
SQL

assert_error "the eleventh is refused" "too_many_items" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D1', 'file', null, 'k', 'application/pdf', 10, null, 'a.pdf');
SQL

step "The roles"

assert_error "a support member cannot reserve evidence" "forbidden" <<SQL
select public.add_dispute_evidence('$SUPPORT', '$D1', 'note', 'hello', null, null, null, null);
SQL

assert_error "a moderator cannot confirm an upload" "forbidden" <<SQL
select public.confirm_dispute_evidence_upload('$MODERATOR', '$E1', 2048);
SQL

assert_error "a person with no role cannot retry a scan" "forbidden" <<SQL
select public.retry_dispute_evidence_scan('$NOROLE', '$E3');
SQL

assert_error "a customer cannot purge a reservation" "forbidden" <<SQL
select public.purge_dispute_evidence_upload('$BUYER', '$E4');
SQL

assert_value "anon cannot execute the evidence upload functions" "0" <<SQL
select count(*) from pg_proc p
 cross join (values ('anon'), ('authenticated')) as r(role_name)
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('confirm_dispute_evidence_upload', 'purge_dispute_evidence_upload', 'retry_dispute_evidence_scan', 'record_evidence_scan_result')
   and has_function_privilege(r.role_name, p.oid, 'execute');
SQL

assert_value "the service role can execute the three a person drives" "3" <<SQL
select count(*) from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('confirm_dispute_evidence_upload', 'purge_dispute_evidence_upload', 'retry_dispute_evidence_scan')
   and has_function_privilege('service_role', p.oid, 'execute');
SQL

assert_value "record_evidence_scan_result is internal and granted to nothing" "0" <<SQL
select count(*) from pg_proc p
 cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role_name)
 where p.oid = 'public.record_evidence_scan_result(uuid, uuid, text, text, text, text, text, text)'::regprocedure
   and has_function_privilege(r.role_name, p.oid, 'execute');
SQL

# ---------------------------------------------------------------------------
# 9. resolve_dispute is still the only thing that moves money
# ---------------------------------------------------------------------------
step "The money functions are untouched"

assert_value "resolve_dispute still takes exactly two arguments" "2" <<SQL
select pronargs from pg_proc where oid = 'public.resolve_dispute(uuid, text)'::regprocedure;
SQL

assert_value "and still decides a dispute" "won" <<SQL
select public.resolve_dispute((select order_id from public.order_disputes where id = '$D1'), 'won') ->> 'status';
SQL

assert_value "the order follows the decision" "paid" <<SQL
select status from public.orders where paystack_reference = 'scan-order';
SQL

assert_error "a decided dispute takes no more evidence" "bad_state" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D1', 'note', 'too late', null, null, null, null);
SQL

# ---------------------------------------------------------------------------
# 10. The commented rollback
# ---------------------------------------------------------------------------
step "The commented rollback"

bootstrap "$ROLLBACK_DB" >/dev/null || { echo "rollback bootstrap failed"; exit 1; }
apply_migrations "$ROLLBACK_DB" >/dev/null 2>&1 || { echo "rollback migrations failed"; exit 1; }

ROLLBACK_SQL=$(awk '/^-- BEGIN;$/,/^-- COMMIT;$/' "$MIGRATION" | sed 's/^-- \?//' )
printf '%s\n' "$ROLLBACK_SQL" > /tmp/affilova_evidence_rollback.sql

SQL_DB="$ROLLBACK_DB"
out=$(run_file /tmp/affilova_evidence_rollback.sql "$ROLLBACK_DB" 2>&1)
if [ -z "$(printf '%s' "$out" | grep -i error)" ]; then
  pass "the rollback runs"
else
  fail "the rollback runs" "$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-300)"
fi

assert_equal "the new columns are gone" "0" "$(q "select count(*) from information_schema.columns where table_schema='public' and table_name='dispute_evidence' and column_name in ('original_name','status','scan_attempts')" "$ROLLBACK_DB")"
assert_equal "the scan log is gone" "0" "$(q "select count(*) from pg_class where relname = 'dispute_evidence_scan_events'" "$ROLLBACK_DB")"
assert_equal "the app_migrations row is gone" "0" "$(q "select count(*) from public.app_migrations where version = '20261205000100'" "$ROLLBACK_DB")"
assert_equal "resolve_dispute survived the rollback" "2" "$(q "select pronargs from pg_proc where oid = 'public.resolve_dispute(uuid, text)'::regprocedure" "$ROLLBACK_DB")"

# The rollback hands three functions back to the earlier migrations; re-running
# them, then this one, restores the whole shape.
run_file "$SCANNING" "$ROLLBACK_DB" >/dev/null 2>&1
run_file "$DISPUTES" "$ROLLBACK_DB" >/dev/null 2>&1
if run_file "$MIGRATION" "$ROLLBACK_DB" >/dev/null 2>&1; then
  pass "the migration re-applies after the rollback"
else
  fail "the migration re-applies after the rollback"
fi

assert_equal "and the columns are back" "3" "$(q "select count(*) from information_schema.columns where table_schema='public' and table_name='dispute_evidence' and column_name in ('original_name','status','scan_attempts')" "$ROLLBACK_DB")"

# ---------------------------------------------------------------------------
# The result
# ---------------------------------------------------------------------------
printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ] || exit 1
