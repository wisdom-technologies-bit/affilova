// The money arithmetic a public page is allowed to show.
//
// This module is a copy of the two database functions that actually move money,
// written out so a page can compute an example without a database read:
//
//   public.compute_split          (supabase/migrations/20261116000200_commerce_core.sql:559)
//   public.compute_withdrawal_fee (supabase/migrations/20261116000200_commerce_core.sql:621)
//
// It is a copy, so it has to be a faithful one: lib/pricing/fees.test.ts runs a
// table of cases against both the rules and the parity table recorded from the
// SQL, and a property test over random inputs proving the three parts always sum
// to the price and are never negative.
//
// Every amount is an integer number of kobo, and every rule is a whole number of
// basis points (1/100 of a percent). Nothing here is a float: the same rule the
// rest of the product follows, so an example on a marketing page cannot disagree
// with the ledger by a kobo.
//
// The functions take the rules as arguments. They never read lib/site-config.ts,
// so the page passes the constants in (lib/pricing/rules.ts builds them once) and
// a test can drive any fee, hold or limit without touching the environment.

/** The rules a split is computed under, all whole numbers. */
export interface SplitRules {
  /** The platform's share of the price, in basis points. */
  platformFeeBps: number
  /** The affiliate's share of the price, in basis points. Ignored without an affiliate. */
  commissionBps: number
  /** Whether the sale came through an affiliate. */
  hasAffiliate: boolean
}

/** The three parts of one sale. They always add up to the price. */
export interface Split {
  platformFeeKobo: number
  affiliateCommissionKobo: number
  vendorNetKobo: number
}

/** The withdrawal rules, as the database settings hold them. */
export interface WithdrawalRules {
  /** The smallest amount a person may withdraw. Anything below it is refused. */
  minimumKobo: number
  /** The fee, in basis points of the amount. */
  feeBps: number
  /** The smallest fee charged, whatever the amount. */
  feeMinKobo: number
  /** The largest fee charged, whatever the amount. */
  feeCapKobo: number
}

export type WithdrawalResult =
  | { ok: true; amountKobo: number; feeKobo: number; netKobo: number }
  | { ok: false; reason: "invalid_amount" | "below_minimum" }

const BPS_DIVISOR = 10_000

function isWhole(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value)
}

/**
 * The platform's fee, the affiliate's commission and what the vendor keeps.
 *
 * platform fee = floor(price x fee bps / 10000)
 * affiliate    = 0 without an affiliate, else floor(price x commission bps / 10000)
 * vendor net   = price - platform fee - affiliate
 *
 * The vendor absorbs the rounding: the two shares are floored and the vendor's
 * line is the remainder, so the three parts always add up to the price exactly.
 *
 * Throws the same `invalid_split` case the database raises, so a caller that
 * skipped its own validation fails loudly here rather than showing a wrong
 * number. The public calculator validates before it calls this.
 */
export function computeSplit(priceKobo: number, rules: SplitRules): Split {
  if (!isWhole(priceKobo) || priceKobo < 0) {
    throw new RangeError("invalid_split")
  }

  if (!isWhole(rules.commissionBps) || rules.commissionBps < 0 || rules.commissionBps > BPS_DIVISOR) {
    throw new RangeError("invalid_split")
  }

  if (!isWhole(rules.platformFeeBps) || rules.platformFeeBps < 0 || rules.platformFeeBps > BPS_DIVISOR) {
    throw new RangeError("invalid_split")
  }

  const platformFeeKobo = Math.floor((priceKobo * rules.platformFeeBps) / BPS_DIVISOR)
  const affiliateCommissionKobo = rules.hasAffiliate
    ? Math.floor((priceKobo * rules.commissionBps) / BPS_DIVISOR)
    : 0
  const vendorNetKobo = priceKobo - platformFeeKobo - affiliateCommissionKobo

  if (platformFeeKobo < 0 || affiliateCommissionKobo < 0 || vendorNetKobo < 0) {
    throw new RangeError("invalid_split")
  }

  return { platformFeeKobo, affiliateCommissionKobo, vendorNetKobo }
}

/**
 * What a withdrawal costs, and what arrives in the bank account.
 *
 * fee = least(cap, greatest(min, floor(amount x bps / 10000)))
 *
 * An amount below the minimum is refused before any fee is computed, which is
 * what the database does: it raises `invalid_amount` rather than returning a fee
 * for a withdrawal that cannot happen.
 */
export function computeWithdrawalFee(amountKobo: number, rules: WithdrawalRules): WithdrawalResult {
  if (!isWhole(amountKobo) || amountKobo <= 0) {
    return { ok: false, reason: "invalid_amount" }
  }

  if (amountKobo < rules.minimumKobo) {
    return { ok: false, reason: "below_minimum" }
  }

  const proportional = Math.floor((amountKobo * rules.feeBps) / BPS_DIVISOR)
  const feeKobo = Math.min(rules.feeCapKobo, Math.max(rules.feeMinKobo, proportional))

  return { ok: true, amountKobo, feeKobo, netKobo: amountKobo - feeKobo }
}

/**
 * A percentage a person typed, as basis points: 22.5 becomes 2250.
 *
 * Returns null for anything that is not a percentage with at most two decimals,
 * so a stray keystroke becomes a validation message rather than NaN.
 */
export function percentToBps(percent: number): number | null {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    return null
  }

  const bps = Math.round(percent * 100)

  // A value with more than two decimals (22.505) cannot be stored, so it is
  // refused rather than rounded into a rule the product does not have.
  if (Math.abs(percent * 100 - bps) > 1e-6) {
    return null
  }

  return bps
}

/** Basis points as a percentage, for a sentence: 2250 becomes "22.5". */
export function bpsToPercent(bps: number): number {
  return bps / 100
}
