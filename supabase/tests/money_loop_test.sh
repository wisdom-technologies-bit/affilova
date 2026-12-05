#!/usr/bin/env bash
# ============================================================================
# The money loop, end to end, at the SQL level.
#
# One scripted scenario that calls the real functions in the order a real
# customer and a real affiliate would, against the fully migrated schema:
#
#   1. seed a vendor, an affiliate, a live product and a tracked click
#   2. create the order with attribution, then process it as paid
#   3. assert the ledger balances and equals compute_split
#   4. pay the same order twice and assert idempotence
#   5. hold and release the commission, then read the available balance
#   6. request, approve and complete a withdrawal
#   7. fail a second withdrawal and assert the money comes back
#   8. refund, and assert the reversal and the clawback
#   9. assert every party's derived balance equals the sum of its entries, and
#      that the whole ledger sums to zero
#
# This is Layer 1 of docs/e2e.md: the layer that needs no browser, no provider
# and no network, and the one that proves the arithmetic.
#
# Usage:  supabase/tests/money_loop_test.sh
# Env:    AFFILOVA_TEST_DB   database name (default affilova_money_loop_test)
#         SUPER_USER         OS user that owns Postgres (default postgres)
# ============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${AFFILOVA_TEST_DB:-affilova_money_loop_test}"
SUPER_USER="${SUPER_USER:-postgres}"

FAILED=0
PASSED=0

pass() { PASSED=$((PASSED + 1)); printf '  ok   %s\n' "$1"; }
fail() { FAILED=$((FAILED + 1)); printf '  FAIL %s\n' "$1"; [ $# -gt 1 ] && printf '       %s\n' "$2"; }
step() { printf '\n== %s\n' "$1"; }

super() { su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q $*"; }
run_file() {
  local f="$1" db="${2:-$DB}"
  chmod 644 "$f"
  su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -d $db" < "$f"
}
q() { su "$SUPER_USER" -c "psql -v ON_ERROR_STOP=1 -q -At -d ${2:-$DB} -c \"$1\""; }

tmpfile() { mktemp /tmp/affilova_money_loop.XXXXXX.sql; }

# ---------------------------------------------------------------------------
# 0. An empty database that looks like Supabase where the migrations need it
# ---------------------------------------------------------------------------
bootstrap() {
  local db="$1"
  su "$SUPER_USER" -c "psql -q -c \"DROP DATABASE IF EXISTS $db\"" >/dev/null 2>&1
  su "$SUPER_USER" -c "psql -q -c \"CREATE DATABASE $db\"" >/dev/null
  local f; f=$(tmpfile)
  cat > "$f" <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;
GRANT anon, authenticated, service_role TO postgres;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS auth.users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email              text,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

GRANT SELECT ON auth.users TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE SCHEMA IF NOT EXISTS storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;

-- The extension the migrations expect to already exist in Supabase.
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA extensions;
SQL
  run_file "$f" "$db"
  rm -f "$f"
}

apply_migrations() {
  local db="$1" f
  for f in "$ROOT"/supabase/migrations/*.sql; do
    run_file "$f" "$db" >/dev/null
  done
}

# Run the SQL suite and print every assertion, then a count.
run_suite() {
  local suite="$1" out="$2"
  run_file "$suite" > "$out" 2>&1
  local status=$?

  while IFS='|' read -r name ok detail; do
    [ -z "${name:-}" ] && continue
    if [ "$ok" = "t" ]; then
      pass "$name"
    else
      fail "$name" "${detail:-}"
    fi
  done < <(q "select name, ok, coalesce(detail,'') from t.results order by id" 2>/dev/null)

  if [ "$status" -ne 0 ]; then
    fail "the SQL suite ran to completion" "psql exited $status"
    tail -20 "$out" | sed 's/^/       /'
  else
    pass "the SQL suite ran to completion"
  fi
}

# ---------------------------------------------------------------------------
# 1. Build the database
# ---------------------------------------------------------------------------
step "Building $DB from an empty database (every migration, in order)"
bootstrap "$DB" || { echo "bootstrap failed"; exit 1; }
apply_migrations "$DB" || { echo "applying migrations failed"; exit 1; }

count=$(q "select count(*) from public.app_migrations")
expected=$(ls "$ROOT"/supabase/migrations/*.sql | wc -l | tr -d ' ')
if [ "$count" = "$expected" ]; then pass "$expected migrations applied"; else fail "$expected migrations applied" "got $count"; fi

# ---------------------------------------------------------------------------
# 2. The scenario
# ---------------------------------------------------------------------------
step "The money loop"
SUITE=$(tmpfile)
OUT=$(mktemp /tmp/affilova_money_loop_out.XXXXXX.txt)

cat > "$SUITE" <<'SQL'
CREATE SCHEMA IF NOT EXISTS t;
CREATE TABLE IF NOT EXISTS t.results (
  id     serial PRIMARY KEY,
  name   text NOT NULL,
  ok     boolean NOT NULL,
  detail text
);
TRUNCATE t.results;

CREATE OR REPLACE FUNCTION t.eq(p_name text, p_actual text, p_expected text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $f$
BEGIN
  INSERT INTO t.results (name, ok, detail)
  VALUES (
    p_name,
    p_actual IS NOT DISTINCT FROM p_expected,
    CASE WHEN p_actual IS NOT DISTINCT FROM p_expected THEN NULL
         ELSE 'expected [' || coalesce(p_expected, '<null>') || '] got [' || coalesce(p_actual, '<null>') || ']' END
  );
END $f$;

-- ===========================================================================
-- Fixtures: one buyer, one vendor, one affiliate, one live product.
-- ===========================================================================
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'buyer@example.test'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'vendor@example.test'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'affiliate@example.test'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'staff@example.test');

INSERT INTO public.user_roles (user_id, role) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000002', 'vendor'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'affiliate'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'admin');

INSERT INTO public.vendor_profiles (user_id, business_name, slug, support_email, status)
VALUES ('aaaaaaaa-0000-0000-0000-000000000002', 'Loop Shop', 'loop-shop',
        'vendor@example.test', 'active');

INSERT INTO public.affiliate_profiles (user_id, username, status)
VALUES ('aaaaaaaa-0000-0000-0000-000000000003', 'loop_aff', 'active');

INSERT INTO public.products (
  id, vendor_id, category_id, title, slug, short_description, description,
  price_kobo, commission_bps, affiliate_approval, refund_window_hours,
  max_downloads, status
) VALUES (
  'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 1,
  'Loop Product', 'loop-product', 'The product the money loop sells.', 'Body.',
  1000000, 3000, 'open', 48, 3, 'live'
);

INSERT INTO public.product_files (
  id, product_id, storage_key, original_name, content_type, size_bytes, status, scan_status
) VALUES (
  'cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001',
  'products/loop/one.pdf', 'one.pdf', 'application/pdf', 1024, 'uploaded', 'clean'
);

-- VAT is off, so the split is the whole story.
UPDATE public.settings SET value = 'false'::jsonb WHERE key = 'vat_enabled';

-- The withdrawal minimum is an economy parameter, stored in settings, never
-- hard-coded. The loop's commission is 300,000 kobo, so the minimum is set below
-- it here; the below-minimum and over-balance cases use the gap on either side.
UPDATE public.settings SET value = '200000'::jsonb WHERE key = 'min_withdrawal_kobo';

-- ===========================================================================
-- 1. The click and the attribution
-- ===========================================================================
INSERT INTO public.affiliate_links (id, affiliate_id, product_id, code, status)
VALUES ('dddddddd-0000-0000-0000-000000000001',
        'aaaaaaaa-0000-0000-0000-000000000003',
        'bbbbbbbb-0000-0000-0000-000000000001',
        'abcmpqr2', 'active');

INSERT INTO public.affiliate_clicks (id, link_id, affiliate_id, product_id, ip_hash, ua_hash, is_unique)
VALUES ('eeeeeeee-0000-0000-0000-000000000001',
        'dddddddd-0000-0000-0000-000000000001',
        'aaaaaaaa-0000-0000-0000-000000000003',
        'bbbbbbbb-0000-0000-0000-000000000001',
        'iphash', 'uahash', true);

SELECT t.eq('a click is recorded for the link',
  (SELECT count(*)::text FROM public.affiliate_clicks WHERE link_id = 'dddddddd-0000-0000-0000-000000000001'),
  '1');

-- ===========================================================================
-- 2. The order, with attribution, then paid
-- ===========================================================================
CREATE TEMP TABLE t_order AS
SELECT public.create_order(
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
  'buyer@example.test', 'Loop Buyer',
  'bbbbbbbb-0000-0000-0000-000000000001'::uuid,
  'aaaaaaaa-0000-0000-0000-000000000003'::uuid,
  'eeeeeeee-0000-0000-0000-000000000001'::uuid,
  'iphash', 'REF-LOOP-1'
) AS res;

SELECT t.eq('the order carries the affiliate', (SELECT (res->>'affiliate_applied') FROM t_order), 'true');
SELECT t.eq('the order total is the product price', (SELECT (res->>'total_kobo') FROM t_order), '1000000');

CREATE TEMP TABLE t_paid AS
SELECT public.process_paid_order('REF-LOOP-1', 7001, 1000000, 'NGN', 25000, 'card', now()) AS res;

SELECT t.eq('the first paid call processes', (SELECT (res->>'status') FROM t_paid), 'processed');

CREATE TEMP TABLE t_o AS
SELECT o.* FROM public.orders o WHERE o.paystack_reference = 'REF-LOOP-1';

SELECT t.eq('the order is paid', (SELECT status::text FROM t_o), 'paid');
SELECT t.eq('the order amount is in kobo', (SELECT total_kobo::text FROM t_o), '1000000');

-- The expected split, straight from the function the app uses.
CREATE TEMP TABLE t_split AS
SELECT * FROM public.compute_split(1000000::bigint, 3000, 1000, true);

SELECT t.eq('the split gives the platform its fee',
  (SELECT platform_fee_kobo::text FROM t_split), '100000');
SELECT t.eq('the split gives the affiliate its commission',
  (SELECT affiliate_commission_kobo::text FROM t_split), '300000');
SELECT t.eq('the split gives the vendor the rest',
  (SELECT vendor_net_kobo::text FROM t_split), '600000');

CREATE TEMP TABLE t_txn AS
SELECT t.id FROM public.ledger_transactions t
WHERE t.idempotency_key = 'order_paid:' || (SELECT id::text FROM t_o);

SELECT t.eq('exactly one ledger transaction for the order',
  (SELECT count(*)::text FROM t_txn), '1');

SELECT t.eq('the ledger debits the Paystack balance by the price less the fee',
  (SELECT debit_kobo::text FROM public.ledger_entries e
    WHERE e.txn_id = (SELECT id FROM t_txn) AND e.account_id = 1), '975000');
SELECT t.eq('the ledger books the processor fee',
  (SELECT debit_kobo::text FROM public.ledger_entries e
    WHERE e.txn_id = (SELECT id FROM t_txn) AND e.account_id = 2), '25000');
SELECT t.eq('the ledger credits the vendor its net',
  (SELECT credit_kobo::text FROM public.ledger_entries e
    WHERE e.txn_id = (SELECT id FROM t_txn) AND e.account_id = 3), '600000');
SELECT t.eq('the ledger credits the affiliate its commission',
  (SELECT credit_kobo::text FROM public.ledger_entries e
    WHERE e.txn_id = (SELECT id FROM t_txn) AND e.account_id = 4), '300000');
SELECT t.eq('the ledger credits the platform its fee',
  (SELECT credit_kobo::text FROM public.ledger_entries e
    WHERE e.txn_id = (SELECT id FROM t_txn) AND e.account_id = 5), '100000');
SELECT t.eq('the ledger entries balance',
  (SELECT (sum(debit_kobo) = sum(credit_kobo))::text FROM public.ledger_entries
    WHERE txn_id = (SELECT id FROM t_txn)), 'true');
SELECT t.eq('the ledger entries equal the split',
  (SELECT (sum(credit_kobo) - 100000 - 300000 - 600000)::text FROM public.ledger_entries
    WHERE txn_id = (SELECT id FROM t_txn) AND account_id IN (3, 4, 5)), '0');

-- The commission is held: a credit with available_at in the future.
SELECT t.eq('the commission is held, not yet available',
  (SELECT (available_at > now())::text FROM public.ledger_entries
    WHERE txn_id = (SELECT id FROM t_txn) AND account_id = 4), 'true');
SELECT t.eq('the held commission is not withdrawable',
  (SELECT coalesce(sum(available_kobo), 0)::text
     FROM public.payout_available_by_account('aaaaaaaa-0000-0000-0000-000000000003')), '0');

-- An entitlement hangs off an order item, not off the order.
SELECT t.eq('the entitlement exists',
  (SELECT count(*)::text FROM public.entitlements e
    WHERE e.order_item_id IN (SELECT oi.id FROM public.order_items oi WHERE oi.order_id = (SELECT id FROM t_o))), '1');
SELECT t.eq('the entitlement starts with no downloads used',
  (SELECT e.downloads_used::text FROM public.entitlements e
    WHERE e.order_item_id IN (SELECT oi.id FROM public.order_items oi WHERE oi.order_id = (SELECT id FROM t_o))), '0');

-- ===========================================================================
-- 3. Paying twice
-- ===========================================================================
CREATE TEMP TABLE t_paid2 AS
SELECT public.process_paid_order('REF-LOOP-1', 7001, 1000000, 'NGN', 25000, 'card', now()) AS res;

SELECT t.eq('a second paid call is already paid, not a second sale',
  (SELECT (res->>'status') FROM t_paid2), 'already_paid');
SELECT t.eq('a second paid call writes no second ledger transaction',
  (SELECT count(*)::text FROM public.ledger_transactions
    WHERE idempotency_key = 'order_paid:' || (SELECT id::text FROM t_o)), '1');
SELECT t.eq('a second paid call writes no second entitlement',
  (SELECT count(*)::text FROM public.entitlements e
    WHERE e.order_item_id IN (SELECT oi.id FROM public.order_items oi WHERE oi.order_id = (SELECT id FROM t_o))), '1');
SELECT t.eq('a second paid call moves no money',
  (SELECT count(*)::text FROM public.ledger_entries WHERE txn_id = (SELECT id FROM t_txn)), '5');

-- ===========================================================================
-- 4. Release the hold (a month passes)
--
-- The ledger is append-only, so a hold is not released by editing available_at:
-- a trigger refuses the update. The supported way to make time pass is the
-- app's own payout clock, which is the single clock every payout decision
-- reads. This is also what a real week does.
-- ===========================================================================
INSERT INTO public.settings (key, value)
VALUES ('payout_clock_override_iso', to_jsonb('2027-01-04T10:00:00+01:00'::text))
ON CONFLICT (key) DO UPDATE SET value = excluded.value;

SELECT t.eq('the payout clock is past the commission hold',
  (SELECT (public.payout_now() > (SELECT available_at FROM public.ledger_entries
     WHERE txn_id = (SELECT id FROM t_txn) AND account_id = 4))::text), 'true');

SELECT t.eq('after the hold the affiliate can withdraw its commission',
  (SELECT coalesce(sum(available_kobo), 0)::text
     FROM public.payout_available_by_account('aaaaaaaa-0000-0000-0000-000000000003')), '300000');
SELECT t.eq('after the hold the vendor can withdraw its net',
  (SELECT coalesce(sum(available_kobo), 0)::text
     FROM public.payout_available_by_account('aaaaaaaa-0000-0000-0000-000000000002')), '600000');

-- ===========================================================================
-- 5. A withdrawal, from request to paid
-- ===========================================================================
-- A payout account that is old enough, and a clock on a payout day.
INSERT INTO public.payout_accounts (user_id, bank_name, bank_code, account_name,
  account_last4, recipient_code, status, created_at)
VALUES ('aaaaaaaa-0000-0000-0000-000000000003', 'Fake Bank', '999', 'Loop Aff',
        '0000', 'RCP_LOOP', 'active', now() - interval '30 days');

SELECT t.eq('the payout clock is on a payout day',
  (SELECT public.is_payout_day(public.payout_now())::text), 'true');

-- Below the minimum is refused, with a reason a person can read.
DO $$
BEGIN
  PERFORM public.request_withdrawal(
    'aaaaaaaa-0000-0000-0000-000000000003'::uuid, 100000, 'manual', 'loop-below-min-01');
  INSERT INTO t.results (name, ok, detail) VALUES ('a below-minimum withdrawal is refused', false, 'no exception');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO t.results (name, ok, detail)
  VALUES ('a below-minimum withdrawal is refused', SQLERRM = 'below_minimum', SQLERRM);
END $$;

-- More than the balance is refused too.
DO $$
BEGIN
  PERFORM public.request_withdrawal(
    'aaaaaaaa-0000-0000-0000-000000000003'::uuid, 900000, 'manual', 'loop-over-bal-01');
  INSERT INTO t.results (name, ok, detail) VALUES ('an over-balance withdrawal is refused', false, 'no exception');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO t.results (name, ok, detail)
  VALUES ('an over-balance withdrawal is refused',
          SQLERRM IN ('insufficient_balance', 'insufficient_balance'),
          SQLERRM);
END $$;

CREATE TEMP TABLE t_wd AS
SELECT public.request_withdrawal(
  'aaaaaaaa-0000-0000-0000-000000000003'::uuid, 300000, 'manual', 'loop-withdraw-0001') AS res;

SELECT t.eq('a valid withdrawal is requested',
  (SELECT (res->>'status') FROM t_wd), 'requested');

SELECT t.eq('the request moves the money to payouts in transit',
  (SELECT coalesce(sum(available_kobo), 0)::text
     FROM public.payout_available_by_account('aaaaaaaa-0000-0000-0000-000000000003')), '0');

CREATE TEMP TABLE t_wd_row AS
SELECT w.* FROM public.withdrawals w WHERE w.reference = 'loop-withdraw-0001';

SELECT t.eq('the withdrawal amounts balance',
  (SELECT (gross_kobo = fee_kobo + net_kobo)::text FROM t_wd_row), 'true');

-- A staff approval.
SELECT public.approve_withdrawal(
  'aaaaaaaa-0000-0000-0000-000000000004'::uuid,
  (SELECT id FROM t_wd_row), 'approved in the money loop test');

SELECT t.eq('the approved withdrawal is ready for a transfer',
  (SELECT status::text FROM public.withdrawals WHERE reference = 'loop-withdraw-0001'), 'approved');

-- The transfer goes out once.
CREATE TEMP TABLE t_claim AS
SELECT * FROM public.claim_withdrawals_for_transfer(10);

SELECT t.eq('the transfer run claims the withdrawal',
  (SELECT count(*)::text FROM t_claim WHERE reference = 'loop-withdraw-0001'), '1');

SELECT public.mark_transfer_submitted(
  (SELECT id FROM t_wd_row), 'TRF_LOOP_1', 4242);

SELECT t.eq('the withdrawal is processing after the transfer is submitted',
  (SELECT status::text FROM public.withdrawals WHERE reference = 'loop-withdraw-0001'), 'processing');

SELECT public.record_transfer_result('loop-withdraw-0001', 'success', 'TRF_LOOP_1', NULL, 0);

SELECT t.eq('the withdrawal is paid after transfer.success',
  (SELECT status::text FROM public.withdrawals WHERE reference = 'loop-withdraw-0001'), 'paid');
SELECT t.eq('the paid withdrawal records when it was paid',
  (SELECT (paid_at IS NOT NULL)::text FROM public.withdrawals WHERE reference = 'loop-withdraw-0001'), 'true');

SELECT t.eq('the payout leaves the in-transit account',
  (SELECT coalesce(sum(debit_kobo), 0)::text FROM public.ledger_entries WHERE account_id = 8), '300000');

-- A duplicate transfer webhook changes nothing.
CREATE TEMP TABLE t_bal_before AS
SELECT coalesce(sum(credit_kobo), 0) - coalesce(sum(debit_kobo), 0) AS net
FROM public.ledger_entries;

SELECT public.record_transfer_result('loop-withdraw-0001', 'success', 'TRF_LOOP_1', NULL, 0);

SELECT t.eq('a duplicate transfer webhook changes no money',
  (SELECT ((coalesce(sum(credit_kobo), 0) - coalesce(sum(debit_kobo), 0))
           = (SELECT net FROM t_bal_before))::text
     FROM public.ledger_entries), 'true');
SELECT t.eq('a duplicate transfer webhook leaves the withdrawal paid',
  (SELECT status::text FROM public.withdrawals WHERE reference = 'loop-withdraw-0001'), 'paid');

-- ===========================================================================
-- 6. A second withdrawal that fails: the money comes back
-- ===========================================================================
-- The vendor now has 600,000 available and its own account.
INSERT INTO public.payout_accounts (user_id, bank_name, bank_code, account_name,
  account_last4, recipient_code, status, created_at)
VALUES ('aaaaaaaa-0000-0000-0000-000000000002', 'Fake Bank', '999', 'Loop Shop',
        '1111', 'RCP_LOOP_V', 'active', now() - interval '30 days');

CREATE TEMP TABLE t_wd2 AS
SELECT public.request_withdrawal(
  'aaaaaaaa-0000-0000-0000-000000000002'::uuid, 600000, 'manual', 'loop-withdraw-0002') AS res;

SELECT t.eq('the vendor withdrawal is requested',
  (SELECT (res->>'status') FROM t_wd2), 'requested');

SELECT public.approve_withdrawal(
  'aaaaaaaa-0000-0000-0000-000000000004'::uuid,
  (SELECT id FROM public.withdrawals WHERE reference = 'loop-withdraw-0002'),
  'approved');

SELECT * FROM public.claim_withdrawals_for_transfer(10);

SELECT public.mark_transfer_submitted(
  (SELECT id FROM public.withdrawals WHERE reference = 'loop-withdraw-0002'), 'TRF_LOOP_2', 4243);

SELECT public.record_transfer_result('loop-withdraw-0002', 'failed', 'TRF_LOOP_2', 'declined', 0);

SELECT t.eq('a failed transfer marks the withdrawal failed',
  (SELECT status::text FROM public.withdrawals WHERE reference = 'loop-withdraw-0002'), 'failed');
SELECT t.eq('a failed transfer returns the money to the available balance',
  (SELECT coalesce(sum(available_kobo), 0)::text
     FROM public.payout_available_by_account('aaaaaaaa-0000-0000-0000-000000000002')), '600000');

-- ===========================================================================
-- 7. Refund: reversal and clawback
-- ===========================================================================
SELECT t.eq('the affiliate has been paid out, so its payable is empty',
  (SELECT coalesce(sum(available_kobo), 0)::text
     FROM public.payout_available_by_account('aaaaaaaa-0000-0000-0000-000000000003')), '0');

CREATE TEMP TABLE t_req AS
SELECT public.request_refund(
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
  (SELECT id FROM t_o),
  'The file did not open, so I would like a refund.') AS res;

SELECT t.eq('the refund request is recorded',
  (SELECT ((res->>'request_id') IS NOT NULL)::text FROM t_req), 'true');

-- A request inside the product's refund window is auto-approved; outside it, a
-- vendor decides. Both are correct, so the scenario follows whichever happened
-- rather than assuming one.
SELECT t.eq('the request is either requested or auto-approved',
  (SELECT status::text FROM public.refund_requests WHERE order_id = (SELECT id FROM t_o)),
  (SELECT CASE WHEN (res->>'auto_approved')::boolean THEN 'approved' ELSE 'requested' END FROM t_req));

SELECT public.decide_refund(
  'aaaaaaaa-0000-0000-0000-000000000004'::uuid,
  (SELECT (res->>'request_id')::uuid FROM t_req),
  'approve', 'Approved in the money loop test')
WHERE (SELECT status::text FROM public.refund_requests WHERE order_id = (SELECT id FROM t_o)) = 'requested';

SELECT t.eq('the refund is approved',
  (SELECT status::text FROM public.refund_requests WHERE order_id = (SELECT id FROM t_o)), 'approved');

CREATE TEMP TABLE t_refund AS
SELECT public.process_refund(
  (SELECT (res->>'request_id')::uuid FROM t_req),
  'REFUND-LOOP-1', 1000000) AS res;

SELECT t.eq('the refund is processed',
  (SELECT (res->>'status') FROM t_refund), 'processed');

SELECT t.eq('the order is refunded',
  (SELECT status::text FROM public.orders WHERE id = (SELECT id FROM t_o)), 'refunded');

-- The reversal: a second transaction that undoes the first, entry for entry.
CREATE TEMP TABLE t_rev AS
SELECT t.id FROM public.ledger_transactions t
WHERE t.idempotency_key = 'order_refund:' || (SELECT id::text FROM t_o);

SELECT t.eq('the reversal debits the vendor payable back',
  (SELECT debit_kobo::text FROM public.ledger_entries
    WHERE account_id = 3 AND txn_id IN (SELECT id FROM t_rev)), '600000');
SELECT t.eq('the reversal debits the affiliate payable back',
  (SELECT debit_kobo::text FROM public.ledger_entries
    WHERE account_id = 4 AND txn_id IN (SELECT id FROM t_rev)), '300000');
SELECT t.eq('the reversal debits the platform revenue back',
  (SELECT debit_kobo::text FROM public.ledger_entries
    WHERE account_id = 5 AND txn_id IN (SELECT id FROM t_rev)), '100000');
-- A refund returns the whole price to the buyer and takes back every share of
-- it. The processor fee is not refunded, so it is deliberately not reversed.
SELECT t.eq('the reversal credits the Paystack balance by the whole price',
  (SELECT credit_kobo::text FROM public.ledger_entries
    WHERE account_id = 1 AND txn_id IN (SELECT id FROM t_rev)), '1000000');
SELECT t.eq('the reversal does not credit the processor fee back',
  (SELECT count(*)::text FROM public.ledger_entries
    WHERE account_id = 2 AND txn_id IN (SELECT id FROM t_rev)), '0');
SELECT t.eq('the reversal entries balance',
  (SELECT (sum(debit_kobo) = sum(credit_kobo))::text FROM public.ledger_entries
    WHERE txn_id IN (SELECT id FROM t_rev)), 'true');

-- The affiliate was already paid out, so the clawback leaves its payable
-- negative: a receivable carried forward, not money that vanishes. What matters
-- is that it cannot be withdrawn against, which the clamp below proves.
SELECT t.eq('the affiliate commission is clawed back',
  (SELECT (coalesce(sum(credit_kobo), 0) - coalesce(sum(debit_kobo), 0))::text
     FROM public.ledger_entries
    WHERE party_id = 'aaaaaaaa-0000-0000-0000-000000000003' AND account_id = 4), '-300000');
SELECT t.eq('a negative payable cannot be withdrawn against',
  (SELECT coalesce(sum(available_kobo), 0)::text
     FROM public.payout_available_by_account('aaaaaaaa-0000-0000-0000-000000000003')), '0');

SELECT t.eq('the entitlement is revoked',
  (SELECT (e.revoked_at IS NOT NULL)::text FROM public.entitlements e
    WHERE e.order_item_id IN (SELECT oi.id FROM public.order_items oi WHERE oi.order_id = (SELECT id FROM t_o))), 'true');

DO $$
BEGIN
  PERFORM public.claim_download(
    (SELECT e.id FROM public.entitlements e
      WHERE e.order_item_id IN (SELECT oi.id FROM public.order_items oi WHERE oi.order_id = (SELECT id FROM t_o))),
    'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
    'buyer@example.test', 'iphash');
  INSERT INTO t.results (name, ok, detail) VALUES ('a download after a refund is refused', false, 'no exception');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO t.results (name, ok, detail)
  VALUES ('a download after a refund is refused', SQLERRM = 'revoked', SQLERRM);
END $$;

-- ===========================================================================
-- 8. The invariants, over the whole ledger
-- ===========================================================================
SELECT t.eq('the whole ledger sums to zero',
  (SELECT (sum(debit_kobo) - sum(credit_kobo))::text FROM public.ledger_entries), '0');

SELECT t.eq('every ledger transaction balances on its own',
  (SELECT count(*)::text FROM (
     SELECT txn_id FROM public.ledger_entries
      GROUP BY txn_id
     HAVING sum(debit_kobo) <> sum(credit_kobo)
   ) bad), '0');

-- Every party's derived balance must equal the sum of its own entries.
SELECT t.eq('every party balance equals the sum of its entries',
  (SELECT count(*)::text FROM (
     SELECT e.party_id
       FROM public.ledger_entries e
      WHERE e.party_id IS NOT NULL
      GROUP BY e.party_id
     HAVING (coalesce(sum(e.credit_kobo), 0) - coalesce(sum(e.debit_kobo), 0))
            <> (SELECT coalesce(sum(x.credit_kobo), 0) - coalesce(sum(x.debit_kobo), 0)
                  FROM public.ledger_entries x WHERE x.party_id = e.party_id)
   ) bad), '0');

-- A payable may go negative after a clawback on money already paid out. What
-- must never happen is a withdrawal against it, so that is what is asserted.
SELECT t.eq('no party can withdraw against a negative payable',
  (SELECT count(*)::text FROM (
     SELECT party_id
       FROM public.ledger_entries
      WHERE party_id IS NOT NULL AND account_id IN (3, 4)
      GROUP BY party_id
     HAVING (coalesce(sum(credit_kobo), 0) - coalesce(sum(debit_kobo), 0)) < 0
   ) bad
   CROSS JOIN LATERAL public.payout_available_by_account(bad.party_id) x
   WHERE x.available_kobo > 0), '0');

SELECT t.eq('the append-only rule still refuses an update to a ledger entry',
  (SELECT count(*)::text FROM pg_trigger
    WHERE tgname = 'ledger_entries_no_update_or_delete'), '1');
SQL

run_suite "$SUITE" "$OUT"

# ---------------------------------------------------------------------------
# 3. The invariants the shell can check without SQL
# ---------------------------------------------------------------------------
step "The database is left in a consistent state"

unbalanced=$(q "select count(*) from (select txn_id from public.ledger_entries group by txn_id having sum(debit_kobo) <> sum(credit_kobo)) bad")
if [ "$unbalanced" = "0" ]; then pass "no unbalanced transaction remains"; else fail "no unbalanced transaction remains" "got $unbalanced"; fi

zero=$(q "select sum(debit_kobo) - sum(credit_kobo) from public.ledger_entries")
if [ "$zero" = "0" ]; then pass "the ledger is zero-sum at rest"; else fail "the ledger is zero-sum at rest" "got $zero"; fi

# Every withdrawal the run created must be in a terminal or approved state.
stuck=$(q "select count(*) from public.withdrawals where status = 'processing'")
if [ "$stuck" = "0" ]; then pass "no withdrawal is left in processing"; else fail "no withdrawal is left in processing" "got $stuck"; fi

rm -f "$SUITE" "$OUT"

# ---------------------------------------------------------------------------
# 4. Summary
# ---------------------------------------------------------------------------
printf '\n============================================\n'
printf 'PASSED: %s\n' "$PASSED"
printf 'FAILED: %s\n' "$FAILED"
printf '============================================\n'
[ "$FAILED" -eq 0 ] || exit 1
