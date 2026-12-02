#!/usr/bin/env bash
# ============================================================================
# affiliate_link_stats cover harness (migration 20261202000100)
#
# Builds a throwaway local Postgres database that mimics the parts of Supabase
# the migrations depend on, applies EVERY migration in order, and then tests the
# one function this migration changes:
#
#   1. every verify file, then the migration applied a second time
#   2. every key the function returned before, with the same values, for the same
#      seed: the ten old keys are compared string for string against the same
#      function rolled back
#   3. the new key: the product's cover image public id, and null for a product
#      with no cover
#   4. the item object has exactly eleven keys, no more and no fewer
#   5. the filters: only the affiliate's own links, never another affiliate's
#   6. the ordering and the keyset page: busiest first, no gap, no duplicate
#   7. the limit cap, the range guards and the cursor guard, unchanged
#   8. anon and authenticated cannot execute it; the service role can
#   9. the commented rollback restores the old shape (no cover key, ten keys
#      intact, no app_migrations row), then the migration re-applies
#  10. every earlier harness still passes, unchanged
#
# It is deliberately NOT part of `pnpm test`: it needs a local Postgres server
# and a superuser connection.
#
# Usage:  supabase/tests/affiliate_link_stats_cover_test.sh
# Env:    AFFILOVA_TEST_DB       database name (default affilova_link_cover_test)
#         SUPER_USER            OS user that owns the server (default postgres)
#         SKIP_EARLIER_HARNESSES=1  do not run the other harnesses at the end
# ============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${AFFILOVA_TEST_DB:-affilova_link_cover_test}"
ROLLBACK_DB="${DB}_rollback"
SUPER_USER="${SUPER_USER:-postgres}"
MIGRATION="$ROOT/supabase/migrations/20261202000100_affiliate_link_stats_cover.sql"
VERIFY="$ROOT/supabase/verify/20261202000100_affiliate_link_stats_cover_verify.sql"

D0=$(date -u -d 'yesterday' +%F)
D1=$(date -u -d "$D0 - 1 day" +%F)
D2=$(date -u -d "$D0 - 2 days" +%F)

FAILED=0
PASSED=0
pass() { PASSED=$((PASSED + 1)); printf '  ok   %s\n' "$1"; }
fail() { FAILED=$((FAILED + 1)); printf '  FAIL %s\n' "$1"; [ $# -gt 1 ] && printf '       %s\n' "$2"; }
step() { printf '\n== %s\n' "$1"; }

q() { su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d ${2:-$DB} -c \"$1\"" 2>&1; }
run_file() {
  local f="$1" db="${2:-$DB}"
  chmod 644 "$f"
  su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -d $db" < "$f"
}
run_sql() { su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d ${SQL_DB:-$DB}" 2>&1; }

# assert_error <name> <expected fragment> ; SQL on stdin
assert_error() {
  local name="$1" want="$2" out
  out=$(run_sql)
  if printf '%s' "$out" | grep -q "$want"; then
    pass "$name"
  else
    fail "$name" "$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-220)"
  fi
}

# assert_value <name> <expected> ; SQL on stdin
assert_value() {
  local name="$1" want="$2" out
  out=$(run_sql)
  if [ "$out" = "$want" ]; then
    pass "$name"
  else
    fail "$name" "expected $want, got ${out:-<empty>}"
  fi
}

tmpfile() { mktemp /tmp/affilova_link_cover.XXXXXX.sql; }

bootstrap() {
  local db="$1"
  su "$SUPER_USER" -c "psql -q -c \"DROP DATABASE IF EXISTS $db\"" >/dev/null 2>&1
  su "$SUPER_USER" -c "psql -q -c \"CREATE DATABASE $db\"" >/dev/null || return 1
  local f; f=$(tmpfile)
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
SQL
  run_file "$f" "$db"
  local status=$?
  rm -f "$f"
  return $status
}

apply_migrations() {
  local db="$1" f
  for f in "$ROOT"/supabase/migrations/*.sql; do
    run_file "$f" "$db" >/dev/null 2>&1 || { echo "migration failed: $f"; return 1; }
  done
  return 0
}

# ---------------------------------------------------------------------------
# The seed
#
# One vendor, one active affiliate with three links (a covered product, a product
# with no cover at all, and a second covered product that has no clicks), one
# affiliate with no links, one suspended affiliate and one plain user. A third
# affiliate owns 55 links so the limit cap can be proved.
# ---------------------------------------------------------------------------
V1='11111111-1111-4111-8111-111111111101'
A1='22222222-2222-4222-8222-222222222201'
A2='22222222-2222-4222-8222-222222222202'
A_SUSP='22222222-2222-4222-8222-222222222203'
NO_ROLE='22222222-2222-4222-8222-222222222204'
A_MANY='22222222-2222-4222-8222-222222222205'
P_COVER='55555555-5555-4555-8555-555555555501'
P_NOCOVER='55555555-5555-4555-8555-555555555502'
P_SECOND='55555555-5555-4555-8555-555555555503'
L1='66666666-6666-4666-8666-666666666601'
L2='66666666-6666-4666-8666-666666666602'
L3='66666666-6666-4666-8666-666666666603'

seed() {
  local db="$1"
  SQL_DB="$db" run_sql >/dev/null <<SQL
INSERT INTO auth.users (id, email) VALUES
  ('$V1','vendor@example.com'),
  ('$A1','aff-one@example.com'),
  ('$A2','aff-two@example.com'),
  ('$A_SUSP','aff-suspended@example.com'),
  ('$NO_ROLE','plain@example.com'),
  ('$A_MANY','aff-many@example.com');

INSERT INTO public.user_roles (user_id, role) VALUES
  ('$V1','vendor'),
  ('$A1','affiliate'),
  ('$A2','affiliate'),
  ('$A_SUSP','affiliate'),
  ('$A_MANY','affiliate');

INSERT INTO public.vendor_profiles (user_id, business_name, slug, support_email) VALUES
  ('$V1','Cover Vendor','cover-vendor','help@vendor.test');

INSERT INTO public.affiliate_profiles (user_id, username) VALUES
  ('$A1','affiliate_one'),
  ('$A2','affiliate_two'),
  ('$A_SUSP','affiliate_three'),
  ('$A_MANY','affiliate_many');

UPDATE public.affiliate_profiles SET status = 'suspended' WHERE user_id = '$A_SUSP';

INSERT INTO public.products
  (id, vendor_id, category_id, title, slug, short_description, description, price_kobo, commission_bps, status, affiliate_approval, published_at)
VALUES
  ('$P_COVER',   '$V1', 1, 'Covered Product',  'covered-product',  'A short description here', 'Long description', 500000, 2000, 'live', 'open', '${D2}T09:00:00Z'),
  ('$P_NOCOVER', '$V1', 1, 'Bare Product',     'bare-product',     'A short description here', 'Long description', 900000, 3000, 'live', 'open', '${D2}T09:00:00Z'),
  ('$P_SECOND',  '$V1', 1, 'Second Covered',   'second-covered',   'A short description here', 'Long description', 700000, 2500, 'live', 'open', '${D2}T09:00:00Z');

INSERT INTO public.product_images (product_id, cloudinary_public_id, alt_text, is_cover) VALUES
  ('$P_COVER',  'affilova/products/cover-a', 'Cover A', true),
  ('$P_COVER',  'affilova/products/extra-a', 'Extra A', false),
  ('$P_SECOND', 'affilova/products/cover-b', 'Cover B', true);

INSERT INTO public.affiliate_links (id, affiliate_id, product_id, code, alias, label, status) VALUES
  ('$L1', '$A1', '$P_COVER',   'aaaaaaa2', 'calm-notebook', 'Newsletter', 'active'),
  ('$L2', '$A1', '$P_NOCOVER', 'bbbbbbb3', NULL,            NULL,         'archived'),
  ('$L3', '$A1', '$P_SECOND',  'ccccccc4', NULL,            'Story',      'active');

INSERT INTO public.affiliate_daily_stats
  (day, affiliate_id, product_id, link_id, clicks, unique_clicks, orders, order_revenue_kobo, commission_kobo)
VALUES
  ('$D1', '$A1', '$P_COVER',   '$L1', 5, 3, 1, 500000, 10000),
  ('$D1', '$A1', '$P_NOCOVER', '$L2', 2, 2, 0, 0, 0);

-- 55 links for the cap, each with its own label so the unique index is satisfied.
-- The code alphabet has no 0, 1, i, l or o, so the digits come from a hash with
-- 0 and 1 translated to 2 and 3 rather than from a padded counter.
INSERT INTO public.affiliate_links (affiliate_id, product_id, code, label, status)
SELECT '$A_MANY', '$P_COVER',
       'zz' || translate(substr(md5(i::text), 1, 6), '01', '23'),
       'cap ' || i, 'active'
FROM generate_series(1, 55) AS i;
SQL
}

# The ten keys this function returned before the migration, in order, as one
# string. The same expression is run against the rolled-back function and the new
# one, so a difference in any old value fails.
OLD_SHAPE_SQL="
SELECT coalesce(string_agg(
         (x ->> 'link_id') || '|' || (x ->> 'code') || '|' || coalesce(x ->> 'alias','~') || '|' ||
         coalesce(x ->> 'label','~') || '|' || (x ->> 'product_title') || '|' || (x ->> 'status') || '|' ||
         (x ->> 'clicks') || '|' || (x ->> 'unique_clicks') || '|' || (x ->> 'orders') || '|' ||
         (x ->> 'commission_kobo'),
         ' ; ' ORDER BY ord), '<none>')
FROM jsonb_array_elements(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items')
     WITH ORDINALITY AS t(x, ord);"

EXPECTED_OLD="$L1|aaaaaaa2|calm-notebook|Newsletter|Covered Product|active|5|3|1|10000 ; \
$L2|bbbbbbb3|~|~|Bare Product|archived|2|2|0|0 ; \
$L3|ccccccc4|~|Story|Second Covered|active|0|0|0|0"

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

step "Verify files"
for v in "$ROOT"/supabase/verify/*.sql; do
  out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $DB" < "$v" 2>&1)
  total=$(printf '%s\n' "$out" | grep -c '|' || true)
  bad=$(printf '%s\n' "$out" | grep -c '|f$' || true)
  name=$(basename "$v")
  if [ "$bad" = "0" ] && [ "$total" -gt 0 ]; then
    pass "$name ($total checks)"
  else
    fail "$name" "$bad false of $total"
    printf '%s\n' "$out" | grep '|f$' | sed 's/^/       /'
  fi
done

step "The migration applied twice"
if run_file "$MIGRATION" >/dev/null 2>&1; then pass "second run succeeds"; else fail "second run succeeds"; fi
again=$(q "select count(*) from public.app_migrations where version = '20261202000100'")
if [ "$again" = "1" ]; then pass "one app_migrations row"; else fail "one app_migrations row" "got $again"; fi

# ---------------------------------------------------------------------------
# 1. Seed and the new key
# ---------------------------------------------------------------------------
step "Seed"
seed "$DB" || { echo "seed failed"; exit 1; }
links=$(q "select count(*) from public.affiliate_links where affiliate_id = '$A1'")
if [ "$links" = "3" ]; then pass "three links seeded for the affiliate"; else fail "three links seeded" "got $links"; fi

step "The new key"
assert_value "the item object has exactly eleven keys" "11" <<SQL
SELECT count(*) FROM jsonb_object_keys(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items' -> 0);
SQL

assert_value "the new key is present on every item" "t" <<SQL
SELECT bool_and(x ? 'cover_public_id')
FROM jsonb_array_elements(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items') x;
SQL

assert_value "a covered product returns its cover image public id" "affilova/products/cover-a" <<SQL
SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items' -> 0 ->> 'cover_public_id';
SQL

assert_value "the cover is the is_cover image, not another image of the product" "t" <<SQL
SELECT (public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items' -> 0 ->> 'cover_public_id')
       <> 'affilova/products/extra-a';
SQL

assert_value "a product with no cover returns null, not an empty string" "null" <<SQL
SELECT coalesce(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items' -> 1 ->> 'cover_public_id', 'null');
SQL

assert_value "each item carries its own product's cover" "affilova/products/cover-a|~|affilova/products/cover-b" <<SQL
SELECT string_agg(coalesce(x ->> 'cover_public_id', '~'), '|' ORDER BY ord)
FROM jsonb_array_elements(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items')
     WITH ORDINALITY AS t(x, ord);
SQL

# ---------------------------------------------------------------------------
# 2. Every old key, with the same values
# ---------------------------------------------------------------------------
step "The ten keys it returned before"
assert_value "the old keys and their values are unchanged" "$EXPECTED_OLD" <<< "$OLD_SHAPE_SQL"

assert_value "next_cursor is still null on a complete page" "null" <<SQL
SELECT coalesce(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) ->> 'next_cursor', 'null');
SQL

# ---------------------------------------------------------------------------
# 3. Filters, ordering, paging
# ---------------------------------------------------------------------------
step "Filters, ordering and paging"
assert_value "an affiliate with no links gets an empty page" "0" <<SQL
SELECT jsonb_array_length(public.affiliate_link_stats('$A2', '${D2}', '${D0}', 10, NULL) -> 'items');
SQL

assert_value "the busiest link is first, then the id breaks the tie" "aaaaaaa2|bbbbbbb3|ccccccc4" <<SQL
SELECT string_agg(x ->> 'code', '|' ORDER BY ord)
FROM jsonb_array_elements(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items')
     WITH ORDINALITY AS t(x, ord);
SQL

assert_value "a page of one still returns that link's cover" "affilova/products/cover-a" <<SQL
SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 1, NULL) -> 'items' -> 0 ->> 'cover_public_id';
SQL

assert_value "walking the cursor reaches every link once, covers included" "aaaaaaa2|affilova/products/cover-a,bbbbbbb3|~,ccccccc4|affilova/products/cover-b" <<SQL
WITH RECURSIVE walk AS (
  SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 1, NULL) AS page
  UNION ALL
  SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 1, walk.page -> 'next_cursor')
  FROM walk
  WHERE walk.page -> 'next_cursor' <> 'null'::jsonb
)
SELECT string_agg((x ->> 'code') || '|' || coalesce(x ->> 'cover_public_id', '~'), ',' ORDER BY ord)
FROM (SELECT page FROM walk) p,
     LATERAL jsonb_array_elements(p.page -> 'items') WITH ORDINALITY AS t(x, ord);
SQL

assert_value "the limit cap is still 50" "50" <<SQL
SELECT jsonb_array_length(public.affiliate_link_stats('$A_MANY', '${D2}', '${D0}', 1000, NULL) -> 'items');
SQL

assert_value "the capped page still has a cursor" "t" <<SQL
SELECT (public.affiliate_link_stats('$A_MANY', '${D2}', '${D0}', 1000, NULL) -> 'next_cursor') <> 'null'::jsonb;
SQL

# ---------------------------------------------------------------------------
# 4. The guards, unchanged
# ---------------------------------------------------------------------------
step "The guards"
assert_error "a user with no affiliate role is refused" "forbidden" <<SQL
SELECT public.affiliate_link_stats('$NO_ROLE', '${D2}', '${D0}', 10, NULL);
SQL

assert_error "a suspended affiliate is refused" "forbidden" <<SQL
SELECT public.affiliate_link_stats('$A_SUSP', '${D2}', '${D0}', 10, NULL);
SQL

assert_error "an unknown id is refused" "forbidden" <<SQL
SELECT public.affiliate_link_stats('99999999-9999-4999-8999-999999999999', '${D2}', '${D0}', 10, NULL);
SQL

assert_error "a reversed range is refused" "invalid_range" <<SQL
SELECT public.affiliate_link_stats('$A1', '${D0}', '${D2}', 10, NULL);
SQL

assert_error "a range longer than a year is refused" "invalid_range" <<SQL
SELECT public.affiliate_link_stats('$A1', '${D2}'::date - 400, '${D0}', 10, NULL);
SQL

assert_error "a cursor that is not an object is refused" "invalid_cursor" <<SQL
SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, '"nope"'::jsonb);
SQL

assert_error "a cursor with a non-uuid id is refused" "invalid_cursor" <<SQL
SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, '{"v":"3","id":"not-a-uuid"}'::jsonb);
SQL

# ---------------------------------------------------------------------------
# 5. Privileges
# ---------------------------------------------------------------------------
step "Privileges"
assert_error "anon cannot execute it" "permission denied" <<SQL
SET ROLE anon;
SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL);
SQL

assert_error "authenticated cannot execute it" "permission denied" <<SQL
SET ROLE authenticated;
SELECT public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL);
SQL

assert_value "the service role can execute it" "3" <<SQL
SET ROLE service_role;
SELECT jsonb_array_length(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items');
SQL

# ---------------------------------------------------------------------------
# 6. Rollback, then re-apply
# ---------------------------------------------------------------------------
step "Rollback"

bootstrap "$ROLLBACK_DB" >/dev/null || { echo "rollback bootstrap failed"; exit 1; }
apply_migrations "$ROLLBACK_DB" || exit 1
seed "$ROLLBACK_DB" || { echo "rollback seed failed"; exit 1; }

RB=$(tmpfile)
awk '
  /^-- ROLLBACK/ { inblock = 1 }
  inblock && /^-- BEGIN;/ { capture = 1 }
  capture { line = $0; sub(/^-- ?/, "", line); print line }
  capture && /^-- COMMIT;/ { exit }
' "$MIGRATION" > "$RB"

if grep -q 'CREATE OR REPLACE FUNCTION public.affiliate_link_stats' "$RB"; then
  pass "the rollback block was extracted"
else
  fail "the rollback block was extracted"
fi

if run_file "$RB" "$ROLLBACK_DB" >/dev/null 2>&1; then
  pass "the rollback runs"
else
  fail "the rollback runs"
fi

rolled=$(q "select count(*) from jsonb_object_keys(public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items' -> 0) where jsonb_object_keys = 'cover_public_id'" "$ROLLBACK_DB")
if [ "$rolled" = "0" ]; then pass "the old shape has no cover key"; else fail "the old shape has no cover key" "got $rolled"; fi

rolled_old=$(SQL_DB="$ROLLBACK_DB" run_sql <<< "$OLD_SHAPE_SQL")
if [ "$rolled_old" = "$EXPECTED_OLD" ]; then
  pass "the rolled-back function returns the same ten keys and values"
else
  fail "the rolled-back function returns the same ten keys and values" "$rolled_old"
fi

recorded=$(q "select count(*) from public.app_migrations where version = '20261202000100'" "$ROLLBACK_DB")
if [ "$recorded" = "0" ]; then pass "the app_migrations row is gone"; else fail "the app_migrations row is gone" "got $recorded"; fi

if run_file "$MIGRATION" "$ROLLBACK_DB" >/dev/null 2>&1; then
  pass "the migration re-applies"
else
  fail "the migration re-applies"
fi

out=$(su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d $ROLLBACK_DB" < "$VERIFY" 2>&1)
bad=$(printf '%s\n' "$out" | grep -c '|f$' || true)
total=$(printf '%s\n' "$out" | grep -c '|' || true)
if [ "$bad" = "0" ] && [ "$total" -gt 0 ]; then
  pass "the verify file passes again ($total checks)"
else
  fail "the verify file passes again" "$bad false of $total"
fi

reapplied=$(SQL_DB="$ROLLBACK_DB" run_sql <<< "$OLD_SHAPE_SQL")
if [ "$reapplied" = "$EXPECTED_OLD" ]; then
  pass "after re-applying, the ten keys are still identical"
else
  fail "after re-applying, the ten keys are still identical" "$reapplied"
fi

cover=$(q "select public.affiliate_link_stats('$A1', '${D2}', '${D0}', 10, NULL) -> 'items' -> 0 ->> 'cover_public_id'" "$ROLLBACK_DB")
if [ "$cover" = "affilova/products/cover-a" ]; then
  pass "after re-applying, the cover key is back"
else
  fail "after re-applying, the cover key is back" "got ${cover:-<empty>}"
fi

rm -f "$RB"

# ---------------------------------------------------------------------------
# 7. Every earlier harness still passes
# ---------------------------------------------------------------------------
if [ "${SKIP_EARLIER_HARNESSES:-0}" = "1" ]; then
  printf '\n== Earlier harnesses skipped (SKIP_EARLIER_HARNESSES=1)\n'
else
  step "Earlier harnesses"
  for h in "$ROOT"/supabase/tests/*_test.sh; do
    name=$(basename "$h")
    [ "$name" = "affiliate_link_stats_cover_test.sh" ] && continue
    if bash "$h" >/tmp/affilova_earlier_harness.log 2>&1; then
      pass "$name"
    else
      fail "$name" "$(tail -3 /tmp/affilova_earlier_harness.log | tr '\n' ' ')"
    fi
  done
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
printf '\n============================================\n'
printf 'PASSED: %d\n' "$PASSED"
printf 'FAILED: %d\n' "$FAILED"
printf '============================================\n'

[ "$FAILED" -eq 0 ] || exit 1
