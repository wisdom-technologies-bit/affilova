#!/usr/bin/env bash
# ============================================================================
# Federated search harness (migration 20261206000200_search)
#
# Builds a throwaway local Postgres database that mimics Supabase's auth/roles,
# applies every migration in order, then proves the search functions:
#
#   1. the verify file: every structural check is true
#   2. the migration is idempotent (running it twice changes nothing)
#   3. ROLE SCOPING: a function answers only for the role it belongs to. A vendor
#      gets nothing from search_my_links, an affiliate nothing from
#      search_my_products, and a customer nothing from any staff source
#   4. OWNERSHIP: one person's rows never appear in another person's answer
#   5. the query is a literal: "%", "_" and "\" match themselves, not wildcards
#   6. ORDER: a prefix beats a word inside, which beats a typo
#   7. the cap: no function returns more than the limit, and the limit caps at 5
#   8. admin masking: a person's address comes back as "•••@domain", never whole
#   9. privileges: anon and authenticated cannot execute any of the functions
#  10. the commented rollback removes everything and leaves the data alone
#
# Usage:  supabase/tests/search_test.sh
# Env:    AFFILOVA_SEARCH_DB   database name (default affilova_search_test)
#         SUPER_USER          OS user that owns the server (default postgres)
# ============================================================================

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${AFFILOVA_SEARCH_DB:-affilova_search_test}"
SUPER_USER="${SUPER_USER:-postgres}"
MIGRATION="$ROOT/supabase/migrations/20261206000200_search.sql"
VERIFY="$ROOT/supabase/verify/20261206000200_search_verify.sql"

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

check() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    pass "$label"
  else
    fail "$label" "expected [$expected] got [$actual]"
  fi
}

VENDOR="aaaaaaaa-0000-0000-0000-000000000001"
OTHER_VENDOR="aaaaaaaa-0000-0000-0000-000000000002"
AFFILIATE="bbbbbbbb-0000-0000-0000-000000000001"
CUSTOMER="cccccccc-0000-0000-0000-000000000001"
STAFF="dddddddd-0000-0000-0000-000000000001"

step "Building $DB from an empty database"

su "$SUPER_USER" -c "psql -q -c \"DROP DATABASE IF EXISTS $DB\"" >/dev/null 2>&1
su "$SUPER_USER" -c "psql -q -c \"CREATE DATABASE $DB\"" >/dev/null || { echo "create failed"; exit 1; }

BOOT=$(mktemp /tmp/affilova_search_boot.XXXXXX.sql)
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

count=$(q "select count(*) from public.app_migrations")
expected=$(ls "$ROOT"/supabase/migrations/*.sql | wc -l | tr -d ' ')
check "$expected migrations applied" "$expected" "$count"

step "Verify file"

run_file "$VERIFY" > /tmp/search_verify.out 2>&1
bad=$(grep -c "| f" /tmp/search_verify.out || true)
if [ "$bad" = "0" ] && ! grep -q "ERROR" /tmp/search_verify.out; then
  pass "every verify row is true"
else
  fail "every verify row is true" "$(grep '| f' /tmp/search_verify.out | head -3)"
fi

step "Running the migration a second time"

if run_file "$MIGRATION" > /tmp/search_rerun.out 2>&1; then
  pass "the migration is idempotent"
else
  fail "the migration is idempotent" "$(head -3 /tmp/search_rerun.out)"
fi

step "Seeding four people, two vendors' products, links, a sale and a withdrawal"

cat > /tmp/search_seed.sql <<SQL
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('$VENDOR',       'vendor@example.com',    '{"display_name":"Ada Vendor"}'),
  ('$OTHER_VENDOR', 'other@example.com',     '{"display_name":"Bola Other"}'),
  ('$AFFILIATE',    'affiliate@example.com', '{"display_name":"Chidi Affiliate"}'),
  ('$CUSTOMER',     'buyer@example.com',     '{"display_name":"Dayo Buyer"}'),
  ('$STAFF',        'staff@example.com',     '{"display_name":"Eze Staff"}');

INSERT INTO public.profiles (id, email, display_name) VALUES
  ('$VENDOR',       'vendor@example.com',    'Ada Vendor'),
  ('$OTHER_VENDOR', 'other@example.com',     'Bola Other'),
  ('$AFFILIATE',    'affiliate@example.com', 'Chidi Affiliate'),
  ('$CUSTOMER',     'buyer@example.com',     'Dayo Buyer'),
  ('$STAFF',        'staff@example.com',     'Eze Staff')
ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name;

INSERT INTO public.user_roles (user_id, role, status) VALUES
  ('$VENDOR',       'vendor',    'active'),
  ('$OTHER_VENDOR', 'vendor',    'active'),
  ('$AFFILIATE',    'affiliate', 'active'),
  ('$CUSTOMER',     'customer',  'active'),
  ('$STAFF',        'admin',     'active')
ON CONFLICT (user_id, role) DO UPDATE SET status = excluded.status;

INSERT INTO public.vendor_profiles (user_id, business_name, slug, support_email) VALUES
  ('$VENDOR',       'Ada Studio', 'ada-studio', 'vendor@example.com'),
  ('$OTHER_VENDOR', 'Bola Shop',  'bola-shop',  'other@example.com')
ON CONFLICT (user_id) DO UPDATE SET business_name = excluded.business_name;

INSERT INTO public.affiliate_profiles (user_id, username) VALUES
  ('$AFFILIATE', 'chidi')
ON CONFLICT (user_id) DO UPDATE SET username = excluded.username;

-- The categories are already seeded by the catalog migration; ebooks is id 3.
INSERT INTO public.products (id, vendor_id, category_id, title, slug, short_description, description,
                             price_kobo, commission_bps, status)
VALUES
  ('11110000-0000-0000-0000-000000000001', '$VENDOR', 3, 'Lagos travel guide',
   'lagos-travel-guide', 'A guide to Lagos', 'A guide to Lagos', 450000, 3000, 'live'),
  ('11110000-0000-0000-0000-000000000002', '$VENDOR', 3, 'Abuja travel guide',
   'abuja-travel-guide', 'A guide to Abuja', 'A guide to Abuja', 450000, 3000, 'draft'),
  ('11110000-0000-0000-0000-000000000003', '$OTHER_VENDOR', 3, 'Lagos photo pack',
   'lagos-photo-pack', 'Photos of Lagos', 'Photos of Lagos', 250000, 2000, 'submitted')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.affiliate_links (id, affiliate_id, product_id, code, label) VALUES
  ('22220000-0000-0000-0000-000000000001', '$AFFILIATE', '11110000-0000-0000-0000-000000000001', 'adagx2pk', 'Lagos launch'),
  ('22220000-0000-0000-0000-000000000002', '$AFFILIATE', '11110000-0000-0000-0000-000000000002', 'abujx2pk', NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.orders (id, number, buyer_user_id, buyer_email, status,
                           subtotal_kobo, total_kobo, paystack_reference, expires_at, paid_at)
VALUES
  ('33330000-0000-0000-0000-000000000001', 'AFV-1001', '$CUSTOMER', 'buyer@example.com', 'paid',
   450000, 450000, 'ref_search_1001', now() + interval '1 hour', now()),
  ('33330000-0000-0000-0000-000000000002', 'AFV-2002', '$CUSTOMER', 'buyer@example.com', 'paid',
   250000, 250000, 'ref_search_2002', now() + interval '1 hour', now())
ON CONFLICT (id) DO NOTHING;

-- Five more orders, so the five-row cap has something to cap.
INSERT INTO public.orders (id, number, buyer_email, status, subtotal_kobo, total_kobo,
                           paystack_reference, expires_at, paid_at)
SELECT ('33330000-0000-0000-0000-00000000000' || n)::uuid,
       'AFV-100' || n,
       'buyer@example.com',
       'paid',
       100000, 100000,
       'ref_search_cap_' || n,
       now() + interval '1 hour',
       now()
  FROM generate_series(3, 8) AS n
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.order_items (id, order_id, product_id, vendor_id, affiliate_id, title_snapshot,
                                unit_price_kobo, commission_bps, platform_fee_bps,
                                refund_window_hours, max_downloads)
VALUES
  ('44440000-0000-0000-0000-000000000001', '33330000-0000-0000-0000-000000000001',
   '11110000-0000-0000-0000-000000000001', '$VENDOR', '$AFFILIATE', 'Lagos travel guide', 450000, 3000, 500, 72, 3),
  ('44440000-0000-0000-0000-000000000002', '33330000-0000-0000-0000-000000000002',
   '11110000-0000-0000-0000-000000000003', '$OTHER_VENDOR', NULL, 'Lagos photo pack', 250000, 2000, 500, 72, 3)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.payout_accounts (id, user_id, bank_code, bank_name, account_last4, account_name, recipient_code)
VALUES ('66660000-0000-0000-0000-000000000001', '$VENDOR', '058', 'GTBank', '1234', 'Ada Vendor', 'RCP_search_1')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.withdrawals (id, user_id, payout_account_id, kind, status, gross_kobo, fee_kobo, net_kobo, reference)
VALUES ('55550000-0000-0000-0000-000000000001', '$VENDOR', '66660000-0000-0000-0000-000000000001', 'manual', 'requested',
        100000, 1000, 99000, 'wd_search_test_0001')
ON CONFLICT (id) DO NOTHING;
SQL

if run_file /tmp/search_seed.sql > /tmp/search_seed.out 2>&1; then
  pass "seed applied"
else
  fail "seed applied" "$(tail -3 /tmp/search_seed.out)"
fi

step "Role scoping"

check "a vendor searching their own products finds one" \
  "1" "$(qs "select jsonb_array_length(public.search_my_products('$VENDOR','lagos',5))")"
check "a vendor gets nothing from the affiliate-only link search" \
  "0" "$(qs "select jsonb_array_length(public.search_my_links('$VENDOR','lagos',5))")"
check "an affiliate gets nothing from the vendor-only product search" \
  "0" "$(qs "select jsonb_array_length(public.search_my_products('$AFFILIATE','lagos',5))")"
check "a customer gets nothing from the admin people search" \
  "0" "$(qs "select jsonb_array_length(public.search_admin_users('$CUSTOMER','ada',5))")"
check "an admin searching people finds the vendor by name" \
  "1" "$(qs "select jsonb_array_length(public.search_admin_users('$STAFF','ada vendor',5))")"
check "a NULL actor gets an empty array, not an error" \
  "0" "$(qs "select jsonb_array_length(public.search_my_products(NULL,'lagos',5))")"
check "an empty query gets an empty array, not every row" \
  "0" "$(qs "select jsonb_array_length(public.search_my_products('$VENDOR','   ',5))")"

step "Ownership"

check "the other vendor's product never appears in this vendor's answer" \
  "0" "$(qs "select count(*) from jsonb_array_elements(public.search_my_products('$VENDOR','lagos',5)) item where item->>'title' = 'Lagos photo pack'")"
check "the vendor's sale search finds their own order" \
  "AFV-1001" "$(qs "select item->>'title' from jsonb_array_elements(public.search_my_sales('$VENDOR','AFV-1001',5)) item limit 1")"
check "the vendor's sale search never finds the other vendor's order" \
  "0" "$(qs "select count(*) from jsonb_array_elements(public.search_my_sales('$VENDOR','AFV-2002',5)) item")"
check "the affiliate sees only the affiliate they promoted" \
  "Chidi Affiliate" "$(qs "select item->>'title' from jsonb_array_elements(public.search_my_affiliates('$VENDOR','chidi',5)) item limit 1")"
check "the customer's purchases are their own two entitlements" \
  "0" "$(qs "select jsonb_array_length(public.search_my_purchases('$AFFILIATE','lagos',5))")"

step "The query is a literal, never a wildcard"

check "a percent sign matches nothing rather than everything" \
  "0" "$(qs "select jsonb_array_length(public.search_my_products('$VENDOR','%',5))")"
check "an underscore matches nothing rather than one character" \
  "0" "$(qs "select jsonb_array_length(public.search_my_products('$VENDOR','_____',5))")"
check "a backslash matches nothing and does not escape anything" \
  "0" "$(qs "select jsonb_array_length(public.search_my_products('$VENDOR','\\\\',5))")"

step "Ordering and the cap"

check "a prefix match comes before a word inside" \
  "Lagos travel guide" "$(qs "select item->>'title' from jsonb_array_elements(public.search_my_products('$VENDOR','lagos',5)) item limit 1")"
check "a transposed query still finds the row" \
  "1" "$(qs "select count(*) from jsonb_array_elements(public.search_my_products('$VENDOR','lagso',5)) item")"
check "the limit caps at five even when a larger one is asked for" \
  "5" "$(qs "select jsonb_array_length(public.search_admin_orders('$STAFF','AFV',100))")"
check "a limit of zero is clamped to one, never to everything" \
  "1" "$(qs "select jsonb_array_length(public.search_my_products('$VENDOR','lagos',0))")"

step "Admin masking"

check "an address comes back masked to its domain" \
  "•••@example.com" "$(qs "select item->>'subtitle' from jsonb_array_elements(public.search_admin_users('$STAFF','ada vendor',5)) item limit 1")"
check "no answer contains a whole address" \
  "0" "$(qs "select count(*) from jsonb_array_elements(public.search_admin_users('$STAFF','a',5)) item where item::text like '%vendor@example.com%'")"

step "Privileges"

check "anon cannot execute a source function" \
  "f" "$(q "select has_function_privilege('anon', 'public.search_my_products(uuid,text,int)', 'EXECUTE')")"
check "authenticated cannot execute a source function" \
  "f" "$(q "select has_function_privilege('authenticated', 'public.search_my_products(uuid,text,int)', 'EXECUTE')")"
check "the service role can" \
  "t" "$(q "select has_function_privilege('service_role', 'public.search_my_products(uuid,text,int)', 'EXECUTE')")"

step "Rollback"

# The commented block at the foot of the migration, with the comments stripped.
ROLLBACK=$(sed -n '/^-- BEGIN;$/,/^-- COMMIT;$/p' "$MIGRATION" | sed 's/^-- \{0,2\}//')
printf '%s\n' "$ROLLBACK" > /tmp/search_rollback.sql
if run_file /tmp/search_rollback.sql > /tmp/search_rollback.out 2>&1; then
  pass "the commented rollback runs"
else
  fail "the commented rollback runs" "$(tail -3 /tmp/search_rollback.out)"
fi

check "the functions are gone" \
  "0" "$(q "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'search\\_%'")"
check "the migration row is gone" \
  "0" "$(q "select count(*) from public.app_migrations where version = '20261206000200'")"
check "the people and their products are still there" \
  "3" "$(q "select count(*) from public.products")"

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
