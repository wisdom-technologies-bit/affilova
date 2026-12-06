#!/usr/bin/env bash
# ============================================================================
# Notification centre harness (migration 20261206000100_notifications)
#
# Builds a throwaway local Postgres database that mimics Supabase's auth/roles,
# applies all migrations in order, and tests:
#   1. the verify file
#   2. running the migration twice on the same database
#   3. create_notification: a row is written, an unknown kind is ignored, a
#      dedupe key makes the second write a no-op, and a switched-off optional
#      kind writes nothing while a mandatory one still writes
#   4. ownership: one person's list, count, summary and mark-read never see or
#      touch another person's rows
#   5. the href CHECK: a relative path passes, a scheme, a protocol-relative
#      path, a backslash and whitespace are all refused
#   6. pagination: the cursor walks the list without skipping or repeating
#   7. the unread count, the summary and the unread-only filter
#   8. preferences: a mandatory kind cannot be switched off, an optional one can
#   9. prune: read rows past 90 days and any row past 180 days go, the rest stay
#  10. privileges: anon and authenticated cannot execute any function
#  11. the commented rollback removes everything and leaves the people alone
#
# Usage:  supabase/tests/notifications_test.sh
# Env:    AFFILOVA_TEST_DB   database name (default affilova_notifications_test)
#         SUPER_USER         OS user that owns the server (default postgres)
# ============================================================================

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${AFFILOVA_TEST_DB:-affilova_notifications_test}"
SUPER_USER="${SUPER_USER:-postgres}"
MIGRATION="$ROOT/supabase/migrations/20261206000100_notifications.sql"
VERIFY="$ROOT/supabase/verify/20261206000100_notifications_verify.sql"

FAILED=0
PASSED=0

pass() { PASSED=$((PASSED + 1)); printf '  ok   %s\n' "$1"; }
fail() { FAILED=$((FAILED + 1)); printf '  FAIL %s\n' "$1"; [ $# -gt 1 ] && printf '       %s\n' "$2"; }
step() { printf '\n== %s\n' "$1"; }

q() { su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $DB -c \"$1\"" 2>&1; }
qs() { su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $DB -c \"set role service_role; $1\"" 2>&1; }

run_file() {
  local f="$1"
  chmod 644 "$f"
  su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -d $DB" < "$f"
}

expect_error() {
  local sql="$1" label="$2" out
  out=$(qs "$sql")
  if printf '%s' "$out" | grep -q "ERROR"; then
    pass "$label"
  else
    fail "$label" "$out"
  fi
}

check() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    pass "$label"
  else
    fail "$label" "expected [$expected] got [$actual]"
  fi
}

A="11111111-1111-1111-1111-111111111111"
B="22222222-2222-2222-2222-222222222222"
C="33333333-3333-3333-3333-333333333333"

step "Building $DB from an empty database"

su "$SUPER_USER" -c "psql -q -c \"DROP DATABASE IF EXISTS $DB\"" >/dev/null 2>&1
su "$SUPER_USER" -c "psql -q -c \"CREATE DATABASE $DB\"" >/dev/null || { echo "create failed"; exit 1; }

BOOT=$(mktemp /tmp/affilova_boot.XXXXXX.sql)
cat > "$BOOT" <<'SQL'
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
SQL

run_file "$BOOT" >/dev/null || { echo "bootstrap failed"; exit 1; }
rm -f "$BOOT"

for f in "$ROOT"/supabase/migrations/*.sql; do
  run_file "$f" >/dev/null || { echo "migration failed: $f"; exit 1; }
done

# Supabase grants the service role full access to every table in public by
# default; the local database has to say so, or a service-role read in a test
# would fail for a reason that does not exist in production.
q "grant select, insert, update, delete on public.notifications to service_role" >/dev/null
q "grant select, insert, update, delete on public.notification_preferences to service_role" >/dev/null

count=$(q "select count(*) from public.app_migrations")
expected=$(ls "$ROOT"/supabase/migrations/*.sql | wc -l | tr -d ' ')
check "$expected migrations applied" "$expected" "$count"

step "Verify file"

run_file "$VERIFY" > /tmp/notifications_verify.out 2>&1
bad=$(grep -c "| f" /tmp/notifications_verify.out || true)
if [ "$bad" = "0" ] && ! grep -q "ERROR" /tmp/notifications_verify.out; then
  pass "every verify row is true"
else
  fail "every verify row is true" "$(grep '| f' /tmp/notifications_verify.out | head -3)"
fi

step "Running the migration a second time"

if run_file "$MIGRATION" > /tmp/notifications_rerun.out 2>&1; then
  pass "the migration is idempotent"
else
  fail "the migration is idempotent" "$(head -3 /tmp/notifications_rerun.out)"
fi

step "Seeding three people"

cat > /tmp/notifications_seed.sql <<SQL
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('$A', 'ada@example.com',  '{"first_name":"Ada"}'::jsonb),
  ('$B', 'bola@example.com', '{"first_name":"Bola"}'::jsonb),
  ('$C', 'chi@example.com',  '{"first_name":"Chi"}'::jsonb)
ON CONFLICT (id) DO NOTHING;
SQL
run_file /tmp/notifications_seed.sql >/dev/null || { echo "seed failed"; exit 1; }
check "three profiles exist" "3" "$(q "select count(*) from public.profiles")"

KINDS="ARRAY['vendor.sale','affiliate.withdrawal_paid']::text[]"

step "create_notification writes one row"

qs "select public.create_notification('$A', 'vendor.sale', 'A sale was made', 'An eBook, order AFV-1001, ₦2,000.', '/sales', 'sale:1', $KINDS, true)" >/dev/null
check "the row is there" "1" "$(q "select count(*) from public.notifications where user_id = '$A'")"
check "the kind is stored" "vendor.sale" "$(q "select kind from public.notifications where dedupe_key = 'sale:1'")"
check "the body keeps the naira sign" "An eBook, order AFV-1001, ₦2,000." "$(q "select body from public.notifications where dedupe_key = 'sale:1'")"
check "it starts unread" "t" "$(q "select read_at is null from public.notifications where dedupe_key = 'sale:1'")"

step "A second write with the same dedupe key writes nothing"

check "the duplicate answers null" "" "$(qs "select coalesce(public.create_notification('$A', 'vendor.sale', 'A sale was made', 'An eBook, order AFV-1001, ₦2,000.', '/sales', 'sale:1', $KINDS, true)::text, '')")"
check "there is still one row" "1" "$(q "select count(*) from public.notifications where user_id = '$A'")"

step "A kind the catalogue does not know is ignored"

check "an unknown kind answers null" "" "$(qs "select coalesce(public.create_notification('$A', 'vendor.invented', 'Something', 'Something happened here.', '/sales', 'sale:2', $KINDS, true)::text, '')")"
check "nothing was written" "1" "$(q "select count(*) from public.notifications where user_id = '$A'")"

step "A disabled optional kind writes nothing; a mandatory one still writes"

qs "select public.set_notification_preference('$A', 'vendor.sale', false, true, ARRAY[]::text[])" >/dev/null
check "the switched-off kind writes nothing" "" "$(qs "select coalesce(public.create_notification('$A', 'vendor.sale', 'A sale was made', 'An eBook, order AFV-1002, ₦3,000.', '/sales', 'sale:3', $KINDS, true)::text, '')")"
check "the mandatory kind ignores the switch" "t" "$(qs "select public.create_notification('$A', 'affiliate.withdrawal_paid', 'A withdrawal was paid', '₦5,000 reached your bank.', '/withdrawals', 'wd:1', $KINDS, false) is not null")"

step "The href CHECK refuses everything that is not a relative path"

expect_error "select public.create_notification('$A', 'vendor.sale', 'A sale was made', 'Body text here.', 'https://evil.example/x', 'h:1', $KINDS, false)" "a full URL is refused"
expect_error "select public.create_notification('$A', 'vendor.sale', 'A sale was made', 'Body text here.', '//evil.example/x', 'h:2', $KINDS, false)" "a protocol-relative path is refused"
expect_error "select public.create_notification('$A', 'vendor.sale', 'A sale was made', 'Body text here.', '/a\\b', 'h:3', $KINDS, false)" "a backslash is refused"
expect_error "select public.create_notification('$A', 'vendor.sale', 'A sale was made', 'Body text here.', '/sales page', 'h:4', $KINDS, false)" "a space is refused"
expect_error "select public.create_notification('$A', 'vendor.sale', 'A sale was made', 'Body text here.', 'sales', 'h:5', $KINDS, false)" "a path with no leading slash is refused"
check "a query string is allowed" "t" "$(qs "select public.create_notification('$A', 'vendor.sale', 'A sale was made', 'Body text here.', '/transactions?tab=reconciliation', 'h:6', $KINDS, false) is not null")"

step "The title and body are length limited"

expect_error "select public.create_notification('$A', 'vendor.sale', repeat('x', 121), 'Body text here.', '/sales', 'h:7', $KINDS, false)" "a 121 character title is refused"
expect_error "select public.create_notification('$A', 'vendor.sale', 'A sale was made', repeat('x', 241), '/sales', 'h:8', $KINDS, false)" "a 241 character body is refused"

step "Ownership: B never sees or marks A's rows"

qs "select public.create_notification('$B', 'vendor.sale', 'A sale was made', 'An eBook, order AFV-2001, ₦1,000.', '/sales', 'sale:b1', $KINDS, false)" >/dev/null
check "A's list has no row of B's" "0" "$(qs "select count(*) from jsonb_array_elements(public.list_notifications('$A', null, 50, false) -> 'items') i where i ->> 'id' in (select id::text from public.notifications where user_id = '$B')")"
check "B's list has no row of A's" "0" "$(qs "select count(*) from jsonb_array_elements(public.list_notifications('$B', null, 50, false) -> 'items') i where i ->> 'id' in (select id::text from public.notifications where user_id = '$A')")"
check "B's unread count is B's own" "1" "$(qs "select public.unread_notification_count('$B')")"
check "B's summary carries only B's rows" "1" "$(qs "select jsonb_array_length(public.notification_summary('$B') -> 'latest')")"
check "B cannot mark A's row read" "0" "$(qs "select public.mark_notifications_read('$B', ARRAY[(select id from public.notifications where user_id = '$A' limit 1)], false)")"
check "A's row is still unread" "1" "$(q "select count(*) from public.notifications where dedupe_key = 'sale:1' and read_at is null")"

step "Marking read, the count and the unread filter"

before=$(qs "select public.unread_notification_count('$A')")
marked=$(qs "select public.mark_notifications_read('$A', ARRAY[(select id from public.notifications where user_id = '$A' and dedupe_key = 'sale:1')], false)")
check "one row was marked" "1" "$marked"
after=$(qs "select public.unread_notification_count('$A')")
check "the count dropped by one" "$((before - 1))" "$after"
check "marking the same row again changes nothing" "0" "$(qs "select public.mark_notifications_read('$A', ARRAY[(select id from public.notifications where user_id = '$A' and dedupe_key = 'sale:1')], false)")"
check "the unread list excludes the read row" "0" "$(qs "select count(*) from jsonb_array_elements(public.list_notifications('$A', null, 50, true) -> 'items') i where i ->> 'id' = (select id::text from public.notifications where dedupe_key = 'sale:1')")"
check "mark all read clears the actor's unread rows" "$after" "$(qs "select public.mark_notifications_read('$A', null, true)")"
check "A has nothing unread" "0" "$(qs "select public.unread_notification_count('$A')")"
check "B is untouched by A's mark all" "1" "$(qs "select public.unread_notification_count('$B')")"

step "Pagination walks the list without skipping or repeating"

qs "select public.create_notification('$C', 'vendor.sale', 'A sale was made', 'Order AFV-3001, ₦1,000.', '/sales', 'p:1', $KINDS, false)" >/dev/null
qs "select public.create_notification('$C', 'vendor.sale', 'A sale was made', 'Order AFV-3002, ₦1,000.', '/sales', 'p:2', $KINDS, false)" >/dev/null
qs "select public.create_notification('$C', 'vendor.sale', 'A sale was made', 'Order AFV-3003, ₦1,000.', '/sales', 'p:3', $KINDS, false)" >/dev/null
qs "select public.create_notification('$C', 'vendor.sale', 'A sale was made', 'Order AFV-3004, ₦1,000.', '/sales', 'p:4', $KINDS, false)" >/dev/null
qs "select public.create_notification('$C', 'vendor.sale', 'A sale was made', 'Order AFV-3005, ₦1,000.', '/sales', 'p:5', $KINDS, false)" >/dev/null

walk=$(qs "with p1 as (select public.list_notifications('$C', null, 2, false) as j), p2 as (select public.list_notifications('$C', (select j from p1) -> 'next_cursor', 2, false) as j), p3 as (select public.list_notifications('$C', (select j from p2) -> 'next_cursor', 2, false) as j) select jsonb_array_length((select j from p1) -> 'items') || '|' || jsonb_array_length((select j from p2) -> 'items') || '|' || jsonb_array_length((select j from p3) -> 'items') || '|' || coalesce(((select j from p3) -> 'next_cursor')::text, 'none')")
check "the three pages hold 2, 2 and 1 rows, and the last has no cursor" "2|2|1|null" "$walk"

overlap=$(qs "with p1 as (select public.list_notifications('$C', null, 2, false) as j), p2 as (select public.list_notifications('$C', (select j from p1) -> 'next_cursor', 2, false) as j) select pg_catalog.count(*) from (select jsonb_array_elements((select j from p1) -> 'items') as a) x join (select jsonb_array_elements((select j from p2) -> 'items') as b) y on (x.a ->> 'id') = (y.b ->> 'id')")
check "the two pages do not overlap" "0" "$overlap"

check "every row appears exactly once across the pages" "5" "$(qs "with p1 as (select public.list_notifications('$C', null, 2, false) as j), p2 as (select public.list_notifications('$C', (select j from p1) -> 'next_cursor', 2, false) as j), p3 as (select public.list_notifications('$C', (select j from p2) -> 'next_cursor', 2, false) as j) select pg_catalog.count(distinct v ->> 'id') from (select jsonb_array_elements((select j from p1) -> 'items') as v union all select jsonb_array_elements((select j from p2) -> 'items') union all select jsonb_array_elements((select j from p3) -> 'items')) all_rows")"

check "a limit above 50 is clamped" "5" "$(qs "select jsonb_array_length(public.list_notifications('$C', null, 5000, false) -> 'items')")"
expect_error "select public.list_notifications('$C', '\"nope\"'::jsonb, 2, false)" "a cursor that is not an object is refused"
expect_error "select public.list_notifications('$C', '{\"at\":\"not-a-date\",\"id\":\"$C\"}'::jsonb, 2, false)" "a cursor with a bad timestamp is refused"

step "Preferences: a mandatory kind cannot be switched off"

expect_error "select public.set_notification_preference('$A', 'affiliate.withdrawal_paid', false, true, ARRAY['affiliate.withdrawal_paid']::text[])" "a mandatory kind refuses in-app off"
expect_error "select public.set_notification_preference('$A', 'affiliate.withdrawal_paid', true, false, ARRAY['affiliate.withdrawal_paid']::text[])" "a mandatory kind refuses email off"
check "an optional kind can be switched off" "f" "$(qs "select (public.set_notification_preference('$B', 'vendor.sale', false, true, ARRAY[]::text[]) ->> 'in_app')::boolean")"
check "the preference is stored once" "1" "$(q "select count(*) from public.notification_preferences where user_id = '$B' and kind = 'vendor.sale'")"
check "saving again updates rather than inserting" "t" "$(qs "select (public.set_notification_preference('$B', 'vendor.sale', true, true, ARRAY[]::text[]) ->> 'in_app')::boolean")"
check "still one row" "1" "$(q "select count(*) from public.notification_preferences where user_id = '$B' and kind = 'vendor.sale'")"

step "Prune: read rows past 90 days and any row past 180 days"

qs "select public.create_notification('$B', 'vendor.sale', 'Old read', 'An old row that was read.', '/sales', 'old:read', $KINDS, false)" >/dev/null
qs "select public.create_notification('$B', 'vendor.sale', 'Old unread', 'An old row nobody read.', '/sales', 'old:unread', $KINDS, false)" >/dev/null
qs "select public.create_notification('$B', 'vendor.sale', 'Recent read', 'A recent row that was read.', '/sales', 'new:read', $KINDS, false)" >/dev/null
q "update public.notifications set created_at = now() - interval '100 days', read_at = now() - interval '95 days' where dedupe_key = 'old:read'" >/dev/null
q "update public.notifications set created_at = now() - interval '200 days' where dedupe_key = 'old:unread'" >/dev/null
q "update public.notifications set read_at = now() where dedupe_key = 'new:read'" >/dev/null
deleted=$(qs "select public.prune_notifications()")
check "two rows were deleted" "2" "$deleted"
check "the read row past 90 days is gone" "0" "$(q "select count(*) from public.notifications where dedupe_key = 'old:read'")"
check "the unread row past 180 days is gone" "0" "$(q "select count(*) from public.notifications where dedupe_key = 'old:unread'")"
check "the recent read row stays" "1" "$(q "select count(*) from public.notifications where dedupe_key = 'new:read'")"
check "a window of zero is clamped, not obeyed" "0" "$(qs "select public.prune_notifications(0, 30)")"

step "Privileges"

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $DB -c 'set role anon; select count(*) from public.notifications'" 2>&1)
if printf '%s' "$out" | grep -qE "permission denied|does not exist"; then pass "anon cannot read the table"; else fail "anon cannot read the table" "$out"; fi

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $DB -c 'set role authenticated; select public.list_notifications(null)'" 2>&1)
if printf '%s' "$out" | grep -q "permission denied"; then pass "authenticated cannot list notifications"; else fail "authenticated cannot list notifications" "$out"; fi

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $DB -c 'set role authenticated; select public.create_notification(null, '\"'\"'vendor.sale'\"'\"', '\"'\"'x'\"'\"', '\"'\"'y'\"'\"', '\"'\"'/sales'\"'\"')'" 2>&1)
if printf '%s' "$out" | grep -q "permission denied"; then pass "authenticated cannot create a notification"; else fail "authenticated cannot create a notification" "$out"; fi

check "service_role can list" "t" "$(qs "select public.list_notifications('$C', null, 2, false) is not null")"

step "The commented rollback removes everything"

ROLLBACK=$(sed -n '/^-- BEGIN;/,/^-- COMMIT;/p' "$MIGRATION" | sed 's/^-- \{0,1\}//')
if printf '%s\n' "$ROLLBACK" | run_file /dev/stdin > /tmp/notifications_rollback.out 2>&1; then
  pass "the rollback block runs"
  check "the functions are gone" "" "$(q "select to_regprocedure('public.list_notifications(uuid, jsonb, int, boolean)')")"
  check "the tables are gone" "" "$(q "select to_regclass('public.notifications')")"
  check "the migration row is gone" "0" "$(q "select count(*) from public.app_migrations where version = '20261206000100'")"
  check "the people are still there" "3" "$(q "select count(*) from public.profiles")"
else
  fail "the rollback block runs" "$(head -3 /tmp/notifications_rollback.out)"
fi

printf '\n%s passed, %s failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
