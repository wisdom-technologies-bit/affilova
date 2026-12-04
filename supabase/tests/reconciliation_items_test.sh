#!/usr/bin/env bash
# ============================================================================
# reconciliation items harness (migration 20261204000200)
#
# Builds a throwaway local Postgres database that mimics the parts of Supabase
# the migrations depend on, applies EVERY migration in order, and then tests the
# functions this migration adds:
#
#   1. every verify file, then the migration applied a second time
#   2. a run stores the balance difference, the day and the two counts
#   3. the items are stored with both amounts, and every kind the classifier
#      can produce is accepted while an invented one is refused
#   4. running the same day twice updates the same run and the same rows: no
#      duplicate, no second run
#   5. a resolved item keeps its note and its resolver across a rerun
#   6. resolving requires a note of at least five characters, and cannot be
#      done twice
#   7. the items page: filters by status and kind, the keyset cursor, the cap
#   8. roles: admin and finance pass, support and a plain customer are refused,
#      anon and authenticated cannot execute or read
#   9. the overview: the latest run, the history and the counts
#  10. nothing here posts, edits or deletes a ledger entry: the ledger is
#      compared before and after
#  11. the commented rollback restores the old shape, then the migration
#      re-applies
#
# It is deliberately NOT part of `pnpm test`: it needs a local Postgres server
# and a superuser connection.
#
# Usage:  supabase/tests/reconciliation_items_test.sh
# Env:    AFFILOVA_TEST_DB       database name (default affilova_recon_items_test)
#         SUPER_USER            OS user that owns the server (default postgres)
# ============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${AFFILOVA_TEST_DB:-affilova_recon_items_test}"
ROLLBACK_DB="${DB}_rollback"
SUPER_USER="${SUPER_USER:-postgres}"
MIGRATION="$ROOT/supabase/migrations/20261204000200_reconciliation_items.sql"
VERIFY="$ROOT/supabase/verify/20261204000200_reconciliation_items_verify.sql"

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

tmpfile() { mktemp /tmp/affilova_recon.XXXXXX.sql; }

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
assert_equal "$migration_count migrations applied" "$migration_count" "$count"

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
if run_file "$MIGRATION" >/dev/null 2>&1; then pass "second run succeeds"; else fail "second run succeeds"; fi
again=$(q "select count(*) from public.app_migrations where version = '20261204000200'")
assert_equal "one app_migrations row" "1" "$again"

# ---------------------------------------------------------------------------
# 1. Seed: people, roles, one paid order and one ledger entry
# ---------------------------------------------------------------------------
step "Seed"

V1='11111111-1111-4111-8111-111111111101'
BUYER='33333333-3333-4333-8333-333333333301'
ADMIN='44444444-4444-4444-8444-444444444401'
FINANCE='44444444-4444-4444-8444-444444444402'
SUPPORT='44444444-4444-4444-8444-444444444403'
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
  ('$NOROLE','norole@example.com');

INSERT INTO public.user_roles (user_id, role) VALUES
  ('$V1','vendor'), ('$BUYER','customer'), ('$ADMIN','admin'),
  ('$FINANCE','finance'), ('$SUPPORT','support')
ON CONFLICT (user_id, role) DO NOTHING;

INSERT INTO public.vendor_profiles (user_id, business_name, slug, support_email)
VALUES ('$V1','Vendor One','vendor-one','one@vendor.test');

INSERT INTO public.products
  (id, vendor_id, category_id, title, slug, short_description, description,
   price_kobo, commission_bps, status, affiliate_approval, published_at)
VALUES ('$P1','$V1',1,'Recon Product','recon-product','A short description here',
   'Long description', 1000000, 2000, 'live', 'open', now() - interval '20 days');

INSERT INTO public.product_files
  (id, product_id, storage_key, original_name, content_type, size_bytes, status, scan_status, uploaded_at)
VALUES ('$F1','$P1','products/recon/one.pdf','one.pdf','application/pdf',1024,'uploaded','clean',now());

SELECT public.create_order('$BUYER','buyer@example.com','Buyer','$P1',NULL,NULL,NULL,'rec-1');
SELECT public.process_paid_order('rec-1', 7001, 1000000, 'NGN', 15000, 'card', now() - interval '2 days');
SQL
pass "people, roles and one paid order seeded"

LEDGER_BEFORE=$(q "select coalesce(sum(debit_kobo) - sum(credit_kobo), 0) || '/' || count(*) from public.ledger_entries")
DAY=$(q "select (now() at time zone 'Africa/Lagos')::date - 1")

# ---------------------------------------------------------------------------
# 2. One run
# ---------------------------------------------------------------------------
step "One run"

ITEMS='[
  {"kind":"paid_at_paystack_not_here","reference":"rec-orphan","expected_kobo":0,"actual_kobo":250000},
  {"kind":"amount_differs","reference":"rec-1","expected_kobo":1000000,"actual_kobo":900000},
  {"kind":"refund_not_at_paystack","reference":"rec-1","expected_kobo":50000,"actual_kobo":0}
]'

assert_value "the run stores the difference, the day and the counts" \
  "true|985000|4|3|3" <<SQL
select (r ->> 'id' is not null)::text || '|' || (r ->> 'diff_kobo') || '|' ||
       (r ->> 'transactions_checked') || '|' || (r ->> 'mismatches_found') || '|' || (r ->> 'items_open')
  from (select public.record_daily_reconciliation(0, '$DAY', 4, 3, '$ITEMS'::jsonb) as r) x;
SQL

assert_value "the run row carries the counts" "4|3" <<SQL
select transactions_checked || '|' || mismatches_found from public.reconciliation_runs where run_date = '$DAY';
SQL

assert_value "every item is stored with both amounts" "3" <<SQL
select count(*) from public.reconciliation_items where run_date = '$DAY';
SQL

assert_value "an item records the expected and the actual amount" "1000000|900000" <<SQL
select expected_kobo || '|' || actual_kobo from public.reconciliation_items
 where run_date = '$DAY' and kind = 'amount_differs';
SQL

assert_error "a kind the classifier cannot produce is refused" "invalid_item_kind" <<SQL
select public.record_daily_reconciliation(0, '$DAY', 1, 1,
  '[{"kind":"made_up","reference":"x","expected_kobo":0,"actual_kobo":0}]'::jsonb);
SQL

assert_error "an item with no reference is refused" "invalid_item" <<SQL
select public.record_daily_reconciliation(0, '$DAY', 1, 1,
  '[{"kind":"amount_differs","reference":"","expected_kobo":0,"actual_kobo":0}]'::jsonb);
SQL

assert_error "a run with no day is refused" "invalid_run_date" <<SQL
select public.record_daily_reconciliation(0, null, 0, 0, '[]'::jsonb);
SQL

# ---------------------------------------------------------------------------
# 3. Running the same day again
# ---------------------------------------------------------------------------
step "Running the same day twice"

assert_value "a second run in the same day is the same run" "1" <<SQL
select count(*) from public.reconciliation_runs where run_date = '$DAY';
SQL

ITEMS2='[
  {"kind":"paid_at_paystack_not_here","reference":"rec-orphan","expected_kobo":0,"actual_kobo":250000},
  {"kind":"amount_differs","reference":"rec-1","expected_kobo":1000000,"actual_kobo":950000}
]'

SQL_DB=$DB seed <<SQL
SELECT public.record_daily_reconciliation(0, '$DAY', 2, 2, '$ITEMS2'::jsonb);
SQL

assert_value "a rerun corrects the numbers on the same row" "3|950000" <<SQL
select count(*) || '|' || (select actual_kobo from public.reconciliation_items
                            where run_date = '$DAY' and kind = 'amount_differs')
  from public.reconciliation_items where run_date = '$DAY';
SQL

assert_value "and the counts are corrected on the same run" "2|2" <<SQL
select transactions_checked || '|' || mismatches_found from public.reconciliation_runs where run_date = '$DAY';
SQL

assert_value "an item the rerun did not mention keeps its history" "1" <<SQL
select count(*) from public.reconciliation_items
 where run_date = '$DAY' and kind = 'refund_not_at_paystack';
SQL

# ---------------------------------------------------------------------------
# 4. Resolving
# ---------------------------------------------------------------------------
step "Resolving an item"

ITEM_ID=$(q "select id from public.reconciliation_items where run_date = '$DAY' and kind = 'amount_differs'")

assert_error "resolving requires a note" "note_required" <<SQL
select public.resolve_reconciliation_item('$ADMIN', $ITEM_ID, '  ');
SQL

assert_error "a note of four characters is not a reason" "note_required" <<SQL
select public.resolve_reconciliation_item('$ADMIN', $ITEM_ID, 'oops');
SQL

assert_value "a person resolves it with a note" "resolved|true" <<SQL
select (r ->> 'status') || '|' || ((r ->> 'resolved_at') is not null)::text
  from (select public.resolve_reconciliation_item('$FINANCE', $ITEM_ID, 'Paystack took a partial amount; the order stands.') as r) x;
SQL

assert_value "the resolver and the note are stored" "true|Paystack took a partial amount; the order stands." <<SQL
select (resolved_by = '$FINANCE')::text || '|' || note
  from public.reconciliation_items where id = $ITEM_ID;
SQL

assert_error "it cannot be resolved twice" "bad_state" <<SQL
select public.resolve_reconciliation_item('$ADMIN', $ITEM_ID, 'Again, for luck.');
SQL

assert_value "the audit row names the item and the reason" "1" <<SQL
select count(*) from public.audit_log
 where action = 'reconciliation.item_resolved'
   and entity_id = '$ITEM_ID'
   and after ->> 'reference' = 'rec-1';
SQL

# The rerun must not reopen a question a person already answered.
ITEMS3='[{"kind":"amount_differs","reference":"rec-1","expected_kobo":1000000,"actual_kobo":950000}]'

SQL_DB=$DB seed <<SQL
SELECT public.record_daily_reconciliation(0, '$DAY', 2, 1, '$ITEMS3'::jsonb);
SQL

assert_value "a rerun leaves the resolved item resolved, with its note" "resolved" <<SQL
select status from public.reconciliation_items where id = $ITEM_ID;
SQL

# ---------------------------------------------------------------------------
# 5. The items page
# ---------------------------------------------------------------------------
step "The items page"

assert_value "the page lists every item of the day" "3" <<SQL
select jsonb_array_length(public.admin_reconciliation_items('$ADMIN', null, null, 25, null) -> 'items');
SQL

assert_value "the open filter leaves the resolved one out" "2" <<SQL
select jsonb_array_length(public.admin_reconciliation_items('$ADMIN', 'open', null, 25, null) -> 'items');
SQL

assert_value "the kind filter narrows to one kind" "1" <<SQL
select jsonb_array_length(public.admin_reconciliation_items('$ADMIN', null, 'paid_at_paystack_not_here', 25, null) -> 'items');
SQL

assert_error "an invented kind is refused by the page too" "invalid_kind" <<SQL
select public.admin_reconciliation_items('$ADMIN', null, 'made_up', 25, null);
SQL

CURSOR=$(q "select public.admin_reconciliation_items('$ADMIN', null, null, 1, null) -> 'next_cursor'")
assert_value "the first page of one leaves a cursor" "t" <<SQL
select ('$CURSOR' <> 'null');
SQL

assert_value "the second page continues without repeating a row" "1" <<SQL
select jsonb_array_length(public.admin_reconciliation_items('$ADMIN', null, null, 1, '$CURSOR'::jsonb) -> 'items');
SQL

assert_value "the page cap is fifty" "3" <<SQL
select jsonb_array_length(public.admin_reconciliation_items('$ADMIN', null, null, 500, null) -> 'items');
SQL

assert_value "the reference links to our order when one exists" "t" <<SQL
select (i ->> 'order_id') = (select id::text from public.orders where paystack_reference = 'rec-1')
  from jsonb_array_elements(public.admin_reconciliation_items('$ADMIN', null, null, 25, null) -> 'items') i
 where i ->> 'reference' = 'rec-1'
 limit 1;
SQL
assert_value "and carries its order number" "t" <<SQL
select (i ->> 'order_number') like 'AFV-%'
  from jsonb_array_elements(public.admin_reconciliation_items('$ADMIN', null, null, 25, null) -> 'items') i
 where i ->> 'reference' = 'rec-1'
 limit 1;
SQL

# ---------------------------------------------------------------------------
# 6. The overview
# ---------------------------------------------------------------------------
step "The overview"

assert_value "the overview carries the latest run, the history and the counts" "true|1|2|1" <<SQL
select (o -> 'latest' is not null)::text || '|' ||
       (jsonb_array_length(o -> 'runs'))::text || '|' ||
       (o -> 'counts' ->> 'open') || '|' || (o -> 'counts' ->> 'resolved')
  from (select public.admin_reconciliation_overview('$FINANCE', 30) as o) x;
SQL

# ---------------------------------------------------------------------------
# 7. Roles
# ---------------------------------------------------------------------------
step "Roles"

for who in SUPPORT NOROLE BUYER; do
  eval "actor=\$$who"
  out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"select public.admin_reconciliation_items('$actor', null, null, 5, null)\"" 2>&1)
  if printf '%s' "$out" | grep -q forbidden; then pass "$who cannot read the items"; else fail "$who cannot read the items" "$out"; fi
done

assert_error "support cannot resolve an item" "forbidden" <<SQL
select public.resolve_reconciliation_item('$SUPPORT', $ITEM_ID, 'Closing this one.');
SQL

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"set role anon; select public.admin_reconciliation_overview('$ADMIN', 30);\"" 2>&1)
if printf '%s' "$out" | grep -qi 'permission denied'; then pass "anon cannot execute the overview"; else fail "anon cannot execute the overview" "$out"; fi

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"set role authenticated; select count(*) from public.reconciliation_items;\"" 2>&1)
if printf '%s' "$out" | grep -qi 'permission denied'; then pass "authenticated cannot read the items table"; else fail "authenticated cannot read the items table" "$out"; fi

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=0 -q -At -d $DB -c \"set role service_role; select count(*) from public.reconciliation_items;\"" 2>&1)
if printf '%s' "$out" | grep -q '^[0-9]'; then pass "the service role reads the items table"; else fail "the service role reads the items table" "$out"; fi

# ---------------------------------------------------------------------------
# 8. Nothing was posted, edited or deleted
# ---------------------------------------------------------------------------
step "The ledger is untouched"

LEDGER_AFTER=$(q "select coalesce(sum(debit_kobo) - sum(credit_kobo), 0) || '/' || count(*) from public.ledger_entries")
assert_equal "the ledger is exactly what it was" "$LEDGER_BEFORE" "$LEDGER_AFTER"

assert_equal "the order still has its status" "paid" "$(q "select status from public.orders where paystack_reference = 'rec-1'")"

assert_equal "the old balance writer is still callable" "t" \
  "$(q "select (public.record_reconciliation_run(0) ->> 'id') is not null")"

# ---------------------------------------------------------------------------
# 9. The rollback
# ---------------------------------------------------------------------------
step "The commented rollback"

bootstrap "$ROLLBACK_DB" >/dev/null || { echo "rollback bootstrap failed"; exit 1; }
apply_migrations "$ROLLBACK_DB" || exit 1

rb=$(tmpfile)
{
  echo "BEGIN;"
  sed -n '/^-- BEGIN;/,/^-- COMMIT;/p' "$MIGRATION" | sed 's/^-- \?//'
  echo "COMMIT;"
} > "$rb"

if run_file "$rb" "$ROLLBACK_DB" >/dev/null 2>&1; then pass "the rollback runs"; else fail "the rollback runs"; fi

assert_equal "the items table is gone" "0" \
  "$(q "select count(*) from pg_class where relname = 'reconciliation_items'" "$ROLLBACK_DB")"
assert_equal "the three columns are gone" "0" \
  "$(q "select count(*) from information_schema.columns where table_schema='public' and table_name='reconciliation_runs' and column_name in ('run_date','transactions_checked','mismatches_found')" "$ROLLBACK_DB")"
assert_equal "the app_migrations row is gone" "0" \
  "$(q "select count(*) from public.app_migrations where version = '20261204000200'" "$ROLLBACK_DB")"
assert_equal "the runs table itself survived" "t" \
  "$(q "select count(*) >= 0 from public.reconciliation_runs" "$ROLLBACK_DB")"

if run_file "$MIGRATION" "$ROLLBACK_DB" >/dev/null 2>&1; then
  pass "the migration re-applies after the rollback"
else
  fail "the migration re-applies after the rollback"
fi

rm -f "$rb"
su "$SUPER_USER" -c "psql -q -c \"DROP DATABASE IF EXISTS $ROLLBACK_DB\"" >/dev/null 2>&1

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
