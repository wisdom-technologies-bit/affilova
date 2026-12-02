// Answers recorded from the database functions themselves.
//
// Every number in this file was produced by Postgres, not by this repository's
// TypeScript. It is the reference lib/pricing/fees.test.ts holds
// lib/pricing/fees.ts against, so "the page computes the same split as the
// ledger" is a checked claim rather than a comment.
//
// How it was produced (a throwaway local database, not a test dependency):
//
//   service postgresql start
//   supabase/tests/commerce_core_test.sh          # applies every migration
//   su postgres -c "psql -d affilova_commerce_test -f parity.sql"
//
// where parity.sql is the two queries below. Re-run them after a change to
// compute_split, compute_withdrawal_fee or the payout settings, and paste the
// new output here: a mismatch then fails the suite instead of drifting.
//
//   SELECT json_agg(json_build_object(
//     'id', id, 'priceKobo', price, 'commissionBps', commission_bps,
//     'platformFeeBps', platform_bps, 'hasAffiliate', has_affiliate,
//     'platformFeeKobo', s.platform_fee_kobo,
//     'affiliateCommissionKobo', s.affiliate_commission_kobo,
//     'vendorNetKobo', s.vendor_net_kobo) ORDER BY id)
//   FROM cases, LATERAL public.compute_split(
//     price, commission_bps, platform_bps, has_affiliate) s;
//
//   SELECT json_agg(json_build_object('id', id, 'amountKobo', amount,
//     'feeKobo', public.compute_withdrawal_fee(amount)) ORDER BY id)
//   FROM cases;
//
// The withdrawal cases were run against the settings the migrations seed:
// min_withdrawal_kobo 500000, withdrawal_fee_bps 200, withdrawal_fee_min_kobo
// 5000, withdrawal_fee_cap_kobo 200000. A case below min_withdrawal_kobo is
// recorded with feeKobo null because the function raises instead of returning.

export interface SplitCase {
  id: number
  priceKobo: number
  commissionBps: number
  platformFeeBps: number
  hasAffiliate: boolean
  platformFeeKobo: number
  affiliateCommissionKobo: number
  vendorNetKobo: number
}

export interface WithdrawalCase {
  id: number
  amountKobo: number
  /** null when the function refuses the amount as below the minimum. */
  feeKobo: number | null
}

export const SPLIT_CASES_FROM_SQL: readonly SplitCase[] = [
  { id: 1, priceKobo: 1, commissionBps: 0, platformFeeBps: 1000, hasAffiliate: false, platformFeeKobo: 0, affiliateCommissionKobo: 0, vendorNetKobo: 1 },
  { id: 2, priceKobo: 1, commissionBps: 8000, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 0, affiliateCommissionKobo: 0, vendorNetKobo: 1 },
  { id: 3, priceKobo: 3, commissionBps: 5000, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 0, affiliateCommissionKobo: 1, vendorNetKobo: 2 },
  { id: 4, priceKobo: 999, commissionBps: 3333, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 99, affiliateCommissionKobo: 332, vendorNetKobo: 568 },
  { id: 5, priceKobo: 10000, commissionBps: 500, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 1000, affiliateCommissionKobo: 500, vendorNetKobo: 8500 },
  { id: 6, priceKobo: 10001, commissionBps: 1, platformFeeBps: 1, hasAffiliate: true, platformFeeKobo: 1, affiliateCommissionKobo: 1, vendorNetKobo: 9999 },
  { id: 7, priceKobo: 100000, commissionBps: 5000, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 10000, affiliateCommissionKobo: 50000, vendorNetKobo: 40000 },
  { id: 8, priceKobo: 123456, commissionBps: 2250, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 12345, affiliateCommissionKobo: 27777, vendorNetKobo: 83334 },
  { id: 9, priceKobo: 500000, commissionBps: 0, platformFeeBps: 1000, hasAffiliate: false, platformFeeKobo: 50000, affiliateCommissionKobo: 0, vendorNetKobo: 450000 },
  { id: 10, priceKobo: 500000, commissionBps: 8000, platformFeeBps: 1000, hasAffiliate: false, platformFeeKobo: 50000, affiliateCommissionKobo: 0, vendorNetKobo: 450000 },
  { id: 11, priceKobo: 777777, commissionBps: 4321, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 77777, affiliateCommissionKobo: 336077, vendorNetKobo: 363923 },
  { id: 12, priceKobo: 1000000000, commissionBps: 8000, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 100000000, affiliateCommissionKobo: 800000000, vendorNetKobo: 100000000 },
  { id: 13, priceKobo: 1000000000, commissionBps: 10000, platformFeeBps: 0, hasAffiliate: true, platformFeeKobo: 0, affiliateCommissionKobo: 1000000000, vendorNetKobo: 0 },
  { id: 14, priceKobo: 1234567, commissionBps: 7999, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 123456, affiliateCommissionKobo: 987530, vendorNetKobo: 123581 },
  { id: 15, priceKobo: 999999999, commissionBps: 5, platformFeeBps: 1000, hasAffiliate: true, platformFeeKobo: 99999999, affiliateCommissionKobo: 499999, vendorNetKobo: 899500001 },
]

export const WITHDRAWAL_CASES_FROM_SQL: readonly WithdrawalCase[] = [
  { id: 1, amountKobo: 500000, feeKobo: 10000 },
  { id: 2, amountKobo: 500001, feeKobo: 10000 },
  { id: 3, amountKobo: 250000, feeKobo: null },
  { id: 4, amountKobo: 1000000, feeKobo: 20000 },
  { id: 5, amountKobo: 10000000, feeKobo: 200000 },
  { id: 6, amountKobo: 10000001, feeKobo: 200000 },
  { id: 7, amountKobo: 25000000, feeKobo: 200000 },
  { id: 8, amountKobo: 999999999, feeKobo: 200000 },
  { id: 9, amountKobo: 124999, feeKobo: null },
]
