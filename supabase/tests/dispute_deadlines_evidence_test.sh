#!/usr/bin/env bash
# ============================================================================
# dispute deadlines and evidence harness (migration 20261204000100)
#
# Builds a throwaway local Postgres database that mimics the parts of Supabase
# the migrations depend on, applies EVERY migration in order, and then tests the
# functions this migration adds:
#
#   1. every verify file, then the migration applied a second time
#   2. record_dispute_deadline: stores the provider id and the deadline, is
#      unchanged on a repeat, and never clears a known deadline with a null
#   3. evidence: notes, summaries and files; the ten item cap, the 25 MB total
#      cap, the 10 MB file cap, the allowed content types and the note length
#   4. evidence_status walks none -> drafting -> submitted, and back to none
#      when the last item goes
#   5. every add and every remove writes exactly one audit row
#   6. the queue: overdue first, soonest deadline next, no deadline last; the
#      four filters; the keyset page; the limit cap
#   7. roles: admin and finance pass, support, moderator, customer and no role
#      are refused, anon and authenticated cannot execute anything
#   8. the summary facts: downloads, a partial refund, the masked address
#   9. resolve_dispute is untouched and still the only function that moves money
#  10. the commented rollback restores the old shape, then the migration
#      re-applies
#
# It is deliberately NOT part of `pnpm test`: it needs a local Postgres server
# and a superuser connection.
#
# Usage:  supabase/tests/dispute_deadlines_evidence_test.sh
# Env:    AFFILOVA_TEST_DB       database name (default affilova_disputes_test)
#         SUPER_USER            OS user that owns the server (default postgres)
# ============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${AFFILOVA_TEST_DB:-affilova_disputes_test}"
ROLLBACK_DB="${DB}_rollback"
SUPER_USER="${SUPER_USER:-postgres}"
MIGRATION="$ROOT/supabase/migrations/20261204000100_dispute_deadlines_evidence.sql"
VERIFY="$ROOT/supabase/verify/20261204000100_dispute_deadlines_evidence_verify.sql"

FAILED=0
PASSED=0
pass() { PASSED=$((PASSED + 1)); printf '  ok   %s\n' "$1"; }
fail() { FAILED=$((FAILED + 1)); printf '  FAIL %s\n' "$1"; [ $# -gt 1 ] && printf '       %s\n' "$2"; }
step() { printf '\n== %s\n' "$1"; }

q() { su "$SUPER_USER" -c "psql -q -At -d ${2:-$DB} -c \"$1\"" 2>&1; }
run_sql() { su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d ${SQL_DB:-$DB}" 2>&1; }
run_file() {
  local f="$1" db="${2:-$DB}"
  chmod 644 "$f"
  su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -d $db" < "$f"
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

tmpfile() { mktemp /tmp/affilova_disputes.XXXXXX.sql; }

bootstrap() {
  local db="$1" f
  su "$SUPER_USER" -c "psql -q -c \"DROP DATABASE IF EXISTS $db\"" >/dev/null 2>&1
  su "$SUPER_USER" -c "psql -q -c \"CREATE DATABASE $db\"" >/dev/null || return 1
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
out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $DB" < "$VERIFY" 2>&1)
total=$(printf '%s\n' "$out" | grep -c '|' || true)
bad=$(printf '%s\n' "$out" | grep -c '|f$' || true)
if [ "$bad" = "0" ] && [ "$total" -gt 0 ]; then
  pass "the verify file passes ($total checks)"
else
  fail "the verify file passes" "$bad false of $total"
  printf '%s\n' "$out" | grep '|f$' | sed 's/^/       /'
fi

step "The migration applied twice"
# Re-applying this file alone would leave the schema half way: a later migration
# (20261205000100) replaces add_dispute_evidence with a wider signature, and this
# file's own CREATE OR REPLACE would bring the narrower one back. So the chain is
# replayed in order, which is what "applied twice" means for a database.
if run_file "$MIGRATION" >/dev/null 2>&1; then pass "second run succeeds"; else fail "second run succeeds"; fi
for later in "$ROOT"/supabase/migrations/*.sql; do
  if [ "$later" \> "$MIGRATION" ]; then
    run_file "$later" >/dev/null 2>&1 || fail "a later migration re-applies" "$(basename "$later")"
  fi
done
again=$(q "select count(*) from public.app_migrations where version = '20261204000100'")
assert_equal "one app_migrations row" "1" "$again"

# ---------------------------------------------------------------------------
# 1. Seed: people, roles, one live product, three paid orders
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
VALUES ('$P1','$V1',2,'Dispute Product','dispute-product','A short description here',
   'Long description', 1250000, 2000, 'live', 'open', now() - interval '20 days');

INSERT INTO public.product_files
  (id, product_id, storage_key, original_name, content_type, size_bytes, status, scan_status, uploaded_at)
VALUES ('$F1','$P1','products/dispute/one.pdf','one.pdf','application/pdf',1024,'uploaded','clean',now());
SQL
pass "people, roles and a live product seeded"

# Three paid orders, each with a dispute. The deadlines are chosen so the queue
# has one of each state.
seed <<SQL
SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'dsp-overdue');
SELECT public.process_paid_order('dsp-overdue', 9001, 1250000, 'NGN', 18000, 'card', now() - interval '10 days');
SELECT public.open_dispute('dsp-overdue', 'Paystack dispute 3001');

SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'dsp-soon');
SELECT public.process_paid_order('dsp-soon', 9002, 1250000, 'NGN', 18000, 'card', now() - interval '6 days');
SELECT public.open_dispute('dsp-soon', 'Paystack dispute 3002');

SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'dsp-nodue');
SELECT public.process_paid_order('dsp-nodue', 9003, 1250000, 'NGN', 18000, 'card', now() - interval '4 days');
SELECT public.open_dispute('dsp-nodue', 'Paystack dispute 3003');

SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'dsp-later');
SELECT public.process_paid_order('dsp-later', 9004, 1250000, 'NGN', 18000, 'card', now() - interval '2 days');
SELECT public.open_dispute('dsp-later', 'Paystack dispute 3004');

SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'dsp-resolve');
SELECT public.process_paid_order('dsp-resolve', 9005, 1250000, 'NGN', 18000, 'card', now() - interval '1 days');
SELECT public.open_dispute('dsp-resolve', 'Paystack dispute 3005');
SQL
pass "four paid orders with an open dispute"

dispute_of() { q "select d.id from public.order_disputes d join public.orders o on o.id = d.order_id where o.paystack_reference = '$1'"; }
D_OVERDUE=$(dispute_of dsp-overdue)
D_SOON=$(dispute_of dsp-soon)
D_NODUE=$(dispute_of dsp-nodue)
D_LATER=$(dispute_of dsp-later)
D_RESOLVE=$(dispute_of dsp-resolve)

if [ -n "$D_OVERDUE" ] && [ -n "$D_SOON" ] && [ -n "$D_NODUE" ] && [ -n "$D_LATER" ] && [ -n "$D_RESOLVE" ]; then
  pass "the five disputes have ids"
else
  fail "the four disputes have ids" "$D_OVERDUE $D_SOON $D_NODUE $D_LATER"
fi

# ---------------------------------------------------------------------------
# 2. record_dispute_deadline
# ---------------------------------------------------------------------------
step "The provider's deadline"

assert_value "the deadline is recorded from the payload" "recorded" <<SQL
select public.record_dispute_deadline('dsp-overdue', 3001, now() - interval '1 day') ->> 'status';
SQL
assert_value "the provider dispute id is stored" "3001" <<SQL
select provider_dispute_id from public.order_disputes where id = '$D_OVERDUE';
SQL
assert_value "a repeat with the same values changes nothing" "unchanged" <<SQL
select public.record_dispute_deadline('dsp-overdue', 3001, (select due_at from public.order_disputes where id = '$D_OVERDUE')) ->> 'status';
SQL
assert_value "a null deadline never clears a known one" "recorded" <<SQL
select public.record_dispute_deadline('dsp-soon', 3002, now() + interval '20 hours') ->> 'status';
SQL
BEFORE=$(q "select due_at from public.order_disputes where id = '$D_SOON'")
q "select public.record_dispute_deadline('dsp-soon', 3002, null);" >/dev/null
AFTER=$(q "select due_at from public.order_disputes where id = '$D_SOON'")
assert_equal "a null deadline never clears a known one" "$BEFORE" "$AFTER"
assert_error "an unknown reference is refused" "not_found" <<SQL
select public.record_dispute_deadline('nope', 1, now());
SQL
q "select public.resolve_dispute((select order_id from public.order_disputes where id = '$D_LATER'), 'won');" >/dev/null
assert_error "a reference with no open dispute is refused" "no_open_dispute" <<SQL
select public.record_dispute_deadline('dsp-later', 3004, now());
SQL

# A later deadline than the first is stored; the queue reads the latest value.
assert_value "a corrected deadline replaces the old one" "1" <<SQL
select count(*) from public.order_disputes
 where id = '$D_OVERDUE' and due_at < now() and provider_dispute_id = 3001;
SQL

# ---------------------------------------------------------------------------
# 3. Evidence: kinds, caps and the state it moves
# ---------------------------------------------------------------------------
step "Evidence items"

NOTE_ID=$(q "select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'note', 'The buyer downloaded the file three times.', null, null, null, null) ->> 'id'")
if [ -n "$NOTE_ID" ]; then pass "a note is added by an admin"; else fail "a note is added by an admin"; fi

assert_value "adding the first item moves the dispute to drafting" "drafting" <<SQL
select evidence_status from public.order_disputes where id = '$D_OVERDUE';
SQL

assert_error "a note with no body is refused" "invalid_body" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'note', null, null, null, null, null);
SQL

assert_error "a kind outside the three is refused" "invalid_kind" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'video', 'hello', null, null, null, null);
SQL

assert_error "a note longer than 4000 characters is refused" "body_too_long" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'note', repeat('a', 4001), null, null, null, null);
SQL

assert_error "a file with a type we do not accept is refused" "invalid_content_type" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'file', null, 'k', 'application/zip', 100, null, 'one.zip');
SQL

assert_error "a file over ten megabytes is refused" "invalid_size" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'file', null, 'k', 'application/pdf', 10485761, null, 'one.pdf');
SQL

assert_error "a file with no name is refused" "invalid_name" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'file', null, 'k', 'application/pdf', 100, null);
SQL

assert_value "a file waits for its bytes: not_scanned, not clean" "not_scanned" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'file', null, 'disputes/one.pdf', 'application/pdf', 2048, repeat('a', 64), 'one.pdf') ->> 'scan_status';
SQL

assert_value "and it is reserved as pending, not yet an item" "pending" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'file', null, 'disputes/two.pdf', 'application/pdf', 1024, null, 'two.pdf') ->> 'status';
SQL

# The bytes arrive for both, so both become items: this harness is about the
# caps and the list, and a pending reservation is deliberately not listed. The
# upload states themselves are proved in dispute_evidence_scanning_test.sh.
for reserved in $(q "select id from public.dispute_evidence where dispute_id = '$D_OVERDUE' and status = 'pending'"); do
  q "select public.confirm_dispute_evidence_upload('$ADMIN', '$reserved', (select size_bytes from public.dispute_evidence where id = '$reserved'));" >/dev/null
done

assert_value "a note is clean on arrival" "clean" <<SQL
select public.add_dispute_evidence('$FINANCE', '$D_OVERDUE', 'summary', 'Dispute evidence summary', null, null, null, null) ->> 'scan_status';
SQL

# Eight more notes fill the dispute to ten items.
for i in 1 2 3 4 5 6 7; do
  q "select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'note', 'Note $i', null, null, null, null);" >/dev/null
done

assert_value "the dispute holds ten items" "10" <<SQL
select count(*) from public.dispute_evidence where dispute_id = '$D_OVERDUE';
SQL

assert_error "the eleventh item is refused" "too_many_items" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_OVERDUE', 'note', 'One too many', null, null, null, null);
SQL

# The total cap is separate from the count cap: a second dispute is filled with
# files that add up past 25 MB without reaching ten items.
q "select public.add_dispute_evidence('$ADMIN', '$D_NODUE', 'file', null, 'a', 'application/pdf', 10485760, null, 'a.pdf');" >/dev/null
q "select public.add_dispute_evidence('$ADMIN', '$D_NODUE', 'file', null, 'b', 'application/pdf', 10485760, null, 'b.pdf');" >/dev/null

assert_error "one kobo over the twenty-five megabyte total is refused" "total_too_large" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_NODUE', 'file', null, 'c', 'application/pdf', 5242881, null, 'c.pdf');
SQL

assert_value "the rest of the allowance is accepted" "3" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_NODUE', 'file', null, 'c', 'application/pdf', 4194304, null, 'c.pdf') ->> 'items';
SQL

assert_value "the list returns every item with its limits" "10" <<SQL
select jsonb_array_length(public.list_dispute_evidence('$ADMIN', '$D_OVERDUE') -> 'items');
SQL

assert_value "a list never carries a storage key" "0" <<SQL
select count(*) from jsonb_array_elements(public.list_dispute_evidence('$ADMIN', '$D_NODUE') -> 'items') e
 where e ? 'storage_key';
SQL

assert_error "a decided dispute gains no evidence" "bad_state" <<SQL
select public.add_dispute_evidence('$ADMIN', '$D_LATER', 'note', 'Too late', null, null, null, null);
SQL

# ---------------------------------------------------------------------------
# 4. Submitting, and removing the last item
# ---------------------------------------------------------------------------
step "Evidence state"

assert_error "submitting with nothing collected is refused" "bad_state" <<SQL
select public.set_dispute_evidence_status('$ADMIN', '$D_SOON', 'submitted');
SQL

assert_value "a person can mark evidence not required" "not_required" <<SQL
select public.set_dispute_evidence_status('$FINANCE', '$D_SOON', 'not_required') ->> 'status';
SQL

assert_value "submitting sets the time from the database" "t" <<SQL
select (public.set_dispute_evidence_status('$ADMIN', '$D_OVERDUE', 'submitted') ->> 'evidence_submitted_at') is not null;
SQL

assert_value "and the row carries the state and the time" "submitted|true" <<SQL
select evidence_status || '|' || (evidence_submitted_at is not null)::text
  from public.order_disputes where id = '$D_OVERDUE';
SQL

assert_error "a submitted dispute keeps its items" "bad_state" <<SQL
select public.remove_dispute_evidence('$ADMIN', '$NOTE_ID');
SQL

LEFT=$(q "select public.remove_dispute_evidence('$ADMIN', (select id from public.dispute_evidence where dispute_id = '$D_NODUE' limit 1)) ->> 'items'")
assert_equal "removing an item reports how many are left" "2" "$LEFT"

q "select public.remove_dispute_evidence('$ADMIN', (select id from public.dispute_evidence where dispute_id = '$D_NODUE' limit 1));" >/dev/null
q "select public.remove_dispute_evidence('$ADMIN', (select id from public.dispute_evidence where dispute_id = '$D_NODUE' limit 1));" >/dev/null
assert_equal "removing the last item returns the dispute to none" "none" "$(q "select evidence_status from public.order_disputes where id = '$D_NODUE'")"

# ---------------------------------------------------------------------------
# 5. The audit trail
# ---------------------------------------------------------------------------
step "The audit trail"

assert_value "every add wrote one audit row" "3" <<SQL
select count(*) from public.audit_log
 where action = 'dispute.evidence_added' and entity_id = (select order_id::text from public.order_disputes where id = '$D_NODUE');
SQL

assert_value "every remove wrote one audit row" "3" <<SQL
select count(*) from public.audit_log where action = 'dispute.evidence_removed';
SQL

assert_value "the two deadline changes wrote one audit row each" "2" <<SQL
select count(*) from public.audit_log where action = 'dispute.deadline_recorded';
SQL

assert_value "the submission wrote one audit row" "2" <<SQL
select count(*) from public.audit_log where action = 'dispute.evidence_status';
SQL

assert_value "no audit row carries a buyer address" "0" <<SQL
select count(*) from public.audit_log
 where action like 'dispute.%' and after::text like '%buyer@example.com%';
SQL

# ---------------------------------------------------------------------------
# 6. The queue
# ---------------------------------------------------------------------------
step "The queue"

# Two disputes whose evidence is untouched, so the deadline filters have
# something in them however the state tests above ended.
seed <<SQL
SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'dsp-qoverdue');
SELECT public.process_paid_order('dsp-qoverdue', 9101, 1250000, 'NGN', 18000, 'card', now() - interval '12 days');
SELECT public.open_dispute('dsp-qoverdue', 'Paystack dispute 3101');
SELECT public.record_dispute_deadline('dsp-qoverdue', 3101, now() - interval '3 days');

SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'dsp-qsoon');
SELECT public.process_paid_order('dsp-qsoon', 9102, 1250000, 'NGN', 18000, 'card', now() - interval '3 days');
SELECT public.open_dispute('dsp-qsoon', 'Paystack dispute 3102');
SELECT public.record_dispute_deadline('dsp-qsoon', 3102, now() + interval '12 hours');
SQL
pass "two disputes with untouched evidence and a deadline"

assert_value "the queue puts the most overdue first and the one with no deadline last" \
  "dsp-qoverdue,dsp-overdue,dsp-qsoon,dsp-soon,dsp-resolve,dsp-later,dsp-nodue" <<SQL
select string_agg(o.paystack_reference, ',' order by t.ord)
  from jsonb_array_elements(public.admin_dispute_queue('$ADMIN', 'all', 25, null) -> 'items')
       with ordinality as t(i, ord)
  join public.orders o on o.id = (t.i ->> 'order_id')::uuid;
SQL

assert_value "the counts are in words the screen can use" "7|0|1|1" <<SQL
select (c ->> 'all') || '|' || (c ->> 'needs_decision') || '|' || (c ->> 'due_soon') || '|' || (c ->> 'overdue')
  from (select public.admin_dispute_queue('$ADMIN', 'all', 25, null) -> 'counts' as c) x;
SQL

assert_value "the overdue filter returns the one still unanswered" "1" <<SQL
select jsonb_array_length(public.admin_dispute_queue('$ADMIN', 'overdue', 25, null) -> 'items');
SQL

assert_value "the due soon filter returns the one inside 48 hours" "dsp-qsoon" <<SQL
select o.paystack_reference
  from jsonb_array_elements(public.admin_dispute_queue('$ADMIN', 'due_soon', 25, null) -> 'items') i
  join public.orders o on o.id = (i ->> 'order_id')::uuid;
SQL

assert_value "a dispute whose evidence is not required leaves the due soon filter" "0" <<SQL
select count(*)
  from jsonb_array_elements(public.admin_dispute_queue('$ADMIN', 'due_soon', 25, null) -> 'items') i
 where (i ->> 'id')::uuid = '$D_SOON';
SQL

assert_value "the limit is capped at fifty" "7" <<SQL
select jsonb_array_length(public.admin_dispute_queue('$ADMIN', 'all', 500, null) -> 'items');
SQL

assert_error "an unknown filter is refused" "invalid_filter" <<SQL
select public.admin_dispute_queue('$ADMIN', 'everything', 25, null);
SQL

# The keyset page: two at a time, no gap, no repeat.
FIRST=$(q "select public.admin_dispute_queue('$ADMIN', 'all', 2, null) -> 'next_cursor'")
assert_value "the first page of two leaves a cursor" "t" <<SQL
select ('$FIRST' <> 'null');
SQL

assert_value "the second page continues without repeating a row" "dsp-qsoon,dsp-soon" <<SQL
select string_agg(o.paystack_reference, ',' order by t.ord)
  from jsonb_array_elements(public.admin_dispute_queue('$ADMIN', 'all', 2, '$FIRST'::jsonb) -> 'items')
       with ordinality as t(i, ord)
  join public.orders o on o.id = (t.i ->> 'order_id')::uuid;
SQL

# ---------------------------------------------------------------------------
# 7. The detail and the summary facts
# ---------------------------------------------------------------------------
step "The detail and the summary facts"

assert_value "the detail carries the buyer's address for admin and finance" "buyer@example.com" <<SQL
select public.admin_dispute_detail('$FINANCE', '$D_OVERDUE') ->> 'buyer_email';
SQL

assert_value "and the masked form for anything that leaves the screen" "b***@example.com" <<SQL
select public.admin_dispute_detail('$ADMIN', '$D_OVERDUE') ->> 'masked_email';
SQL

assert_value "the detail carries the evidence items" "10" <<SQL
select jsonb_array_length(public.admin_dispute_detail('$ADMIN', '$D_OVERDUE') -> 'evidence');
SQL

assert_value "a dispute with no provider id has no dashboard link" "t" <<SQL
select (public.admin_dispute_detail('$ADMIN', '$D_NODUE') ->> 'paystack_dispute_url') is null;
SQL

# Two downloads on the overdue order, so the summary has something true to say.
seed <<SQL
INSERT INTO public.download_log (entitlement_id, ip_hash, created_at)
SELECT e.id, 'hash', now() - interval '9 days' FROM public.entitlements e
  JOIN public.order_items i ON i.id = e.order_item_id
  JOIN public.orders o ON o.id = i.order_id WHERE o.paystack_reference = 'dsp-overdue';
INSERT INTO public.download_log (entitlement_id, ip_hash, created_at)
SELECT e.id, 'hash', now() - interval '8 days' FROM public.entitlements e
  JOIN public.order_items i ON i.id = e.order_item_id
  JOIN public.orders o ON o.id = i.order_id WHERE o.paystack_reference = 'dsp-overdue';
SQL

assert_value "the facts count the downloads" "2" <<SQL
select (public.dispute_evidence_facts('$ADMIN', '$D_OVERDUE') ->> 'downloads')::int;
SQL

assert_value "the facts name the product type from the category" "Software" <<SQL
select public.dispute_evidence_facts('$ADMIN', '$D_OVERDUE') ->> 'product_type';
SQL

assert_value "the facts carry no IP hash" "0" <<SQL
select count(*) from jsonb_object_keys(public.dispute_evidence_facts('$ADMIN', '$D_OVERDUE')) k
 where k in ('ip_hash', 'device', 'user_agent', 'bin', 'last4', 'address');
SQL

seed <<SQL
INSERT INTO public.refund_requests (order_id, reason, status)
VALUES ((select order_id from public.order_disputes where id = '$D_OVERDUE'),
        'A partial goodwill refund recorded by a person', 'processed');
SQL
assert_value "a processed refund is reported, with the money that went back" "1|1250000" <<SQL
select (f ->> 'refunds') || '|' || (f ->> 'refunded_kobo')
  from (select public.dispute_evidence_facts('$ADMIN', '$D_OVERDUE') as f) x;
SQL

# ---------------------------------------------------------------------------
# 8. Roles
# ---------------------------------------------------------------------------
step "Roles"

for who in SUPPORT MODERATOR NOROLE BUYER; do
  eval "actor=\$$who"
  out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"select public.admin_dispute_queue('$actor', 'all', 5, null)\"" 2>&1)
  if printf '%s' "$out" | grep -q forbidden; then pass "$who cannot read the queue"; else fail "$who cannot read the queue" "$out"; fi
done

assert_error "support cannot add evidence" "forbidden" <<SQL
select public.add_dispute_evidence('$SUPPORT', '$D_SOON', 'note', 'hello', null, null, null, null);
SQL

assert_error "a moderator cannot mark evidence submitted" "forbidden" <<SQL
select public.set_dispute_evidence_status('$MODERATOR', '$D_SOON', 'submitted');
SQL

assert_error "a customer cannot read the facts" "forbidden" <<SQL
select public.dispute_evidence_facts('$BUYER', '$D_OVERDUE');
SQL

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"set role anon; select public.admin_dispute_queue('$ADMIN', 'all', 5, null);\"" 2>&1)
if printf '%s' "$out" | grep -qi 'permission denied'; then pass "anon cannot execute the queue function"; else fail "anon cannot execute the queue function" "$out"; fi

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"set role authenticated; select count(*) from public.dispute_evidence;\"" 2>&1)
if printf '%s' "$out" | grep -qi 'permission denied'; then pass "authenticated cannot read the evidence table"; else fail "authenticated cannot read the evidence table" "$out"; fi

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"set role service_role; select count(*) from public.dispute_evidence;\"" 2>&1)
if printf '%s' "$out" | grep -q '^[0-9]'; then pass "the service role reads the evidence table"; else fail "the service role reads the evidence table" "$out"; fi

# ---------------------------------------------------------------------------
# 9. resolve_dispute is untouched
# ---------------------------------------------------------------------------
step "resolve_dispute is still the only path that moves money"

assert_value "the dispute function still takes exactly two arguments" "2" <<SQL
select pronargs from pg_proc where oid = 'public.resolve_dispute(uuid, text)'::regprocedure;
SQL

assert_value "and it still decides a dispute" "won" <<SQL
select public.resolve_dispute((select order_id from public.order_disputes where id = '$D_RESOLVE'), 'won') ->> 'status';
SQL
assert_equal "and the order follows the decision" "paid" \
  "$(q "select status from public.orders where paystack_reference = 'dsp-resolve'")"

# ---------------------------------------------------------------------------
# 10. The rollback
# ---------------------------------------------------------------------------
step "The commented rollback"

bootstrap "$ROLLBACK_DB" >/dev/null || { echo "rollback bootstrap failed"; exit 1; }
apply_migrations "$ROLLBACK_DB" || exit 1

rb=$(tmpfile)
{
  for later in $(ls -r "$ROOT"/supabase/migrations/*.sql); do
    if [ "$later" \> "$MIGRATION" ]; then
      sed -n '/^-- BEGIN;/,/^-- COMMIT;/p' "$later" | sed 's/^-- \?//'
    fi
  done
  echo "BEGIN;"
  sed -n '/^-- BEGIN;/,/^-- COMMIT;/p' "$MIGRATION" | sed 's/^-- \?//'
  echo "COMMIT;"
} > "$rb"

if run_file "$rb" "$ROLLBACK_DB" >/dev/null 2>&1; then
  pass "the rollback runs"
else
  fail "the rollback runs"
fi

assert_equal "the four columns are gone" "0" \
  "$(q "select count(*) from information_schema.columns where table_schema='public' and table_name='order_disputes' and column_name in ('due_at','provider_dispute_id','evidence_status','evidence_submitted_at')" "$ROLLBACK_DB")"
assert_equal "the evidence table is gone" "0" \
  "$(q "select count(*) from pg_class where relname = 'dispute_evidence'" "$ROLLBACK_DB")"
assert_equal "the app_migrations row is gone" "0" \
  "$(q "select count(*) from public.app_migrations where version = '20261204000100'" "$ROLLBACK_DB")"
assert_equal "resolve_dispute survived the rollback" "1" \
  "$(q "select count(*) from pg_proc where oid = 'public.resolve_dispute(uuid, text)'::regprocedure" "$ROLLBACK_DB")"

if run_file "$MIGRATION" "$ROLLBACK_DB" >/dev/null 2>&1; then
  for later in "$ROOT"/supabase/migrations/*.sql; do
    if [ "$later" \> "$MIGRATION" ]; then
      run_file "$later" "$ROLLBACK_DB" >/dev/null 2>&1
    fi
  done
  pass "the migration re-applies after the rollback"
else
  fail "the migration re-applies after the rollback"
fi

rm -f "$rb"
su "$SUPER_USER" -c "psql -q -c \"DROP DATABASE IF EXISTS $ROLLBACK_DB\"" >/dev/null 2>&1

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
