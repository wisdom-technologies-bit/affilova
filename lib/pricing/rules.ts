// Every fee, limit and window a public page states, gathered once.
//
// The numbers themselves live in lib/site-config.ts and the catalog's own price
// limits; this module only turns them into the shape lib/pricing/fees.ts takes,
// so a page passes rules in rather than typing a percentage. Change a constant
// and every page that reads this changes with it, which
// tests/public-pages.test.ts proves by rendering each page twice.
//
// It is a plain object of numbers and strings on purpose: it crosses from a
// server component into the calculator, and nothing that crosses that boundary
// may be a function or a class.

import { PRICE_MAX_KOBO, PRICE_MIN_KOBO } from "@/lib/catalog/schemas"
import {
  COMMISSION_HOLD_DAYS,
  COMMISSION_RANGE_PERCENT,
  MIN_REFUND_WINDOW_HOURS,
  MIN_WITHDRAWAL_NAIRA,
  PAYOUT_DAYS_TEXT,
  PLATFORM_FEE_PERCENT,
  WITHDRAWAL_FEE,
} from "@/lib/site-config"

import type { WithdrawalRules } from "./fees"

const NAIRA = 100

/** A number of naira as kobo, as a whole number. */
export function nairaToKoboExact(naira: number): number {
  return Math.round(naira * NAIRA)
}

export interface PublicPricingRules {
  /** The platform's share of each sale, in basis points. */
  platformFeeBps: number
  /** The commission a vendor may set, in basis points. */
  commissionMinBps: number
  commissionMaxBps: number
  /** The withdrawal rules the database enforces. */
  withdrawal: WithdrawalRules
  /** The smallest price a product may have, and the largest. */
  priceMinKobo: number
  priceMaxKobo: number
  /** How long a commission is held before it is available. */
  holdDays: number
  /** The days payouts are sent, in words. */
  payoutDaysText: string
  /** The shortest refund window a product may have. */
  refundWindowHours: number
}

export const PRICING_RULES: PublicPricingRules = {
  platformFeeBps: PLATFORM_FEE_PERCENT * 100,
  commissionMinBps: COMMISSION_RANGE_PERCENT.min * 100,
  commissionMaxBps: COMMISSION_RANGE_PERCENT.max * 100,
  withdrawal: {
    minimumKobo: nairaToKoboExact(MIN_WITHDRAWAL_NAIRA),
    feeBps: WITHDRAWAL_FEE.percent * 100,
    feeMinKobo: nairaToKoboExact(WITHDRAWAL_FEE.minNaira),
    feeCapKobo: nairaToKoboExact(WITHDRAWAL_FEE.capNaira),
  },
  priceMinKobo: PRICE_MIN_KOBO,
  priceMaxKobo: PRICE_MAX_KOBO,
  holdDays: COMMISSION_HOLD_DAYS,
  payoutDaysText: PAYOUT_DAYS_TEXT,
  refundWindowHours: MIN_REFUND_WINDOW_HOURS,
}

/**
 * The scenario the calculator shows before anybody touches it, so the page is
 * complete with no JavaScript.
 *
 * The price is the withdrawal minimum, which is a real constant and a price
 * inside the catalog's range; the commission is the middle of the range the
 * vendor may choose from, rounded to a whole percent. Neither is a claim about
 * what a product costs or what an affiliate earns: the page labels the whole
 * block "Example".
 */
export const DEFAULT_SCENARIO = {
  priceNaira: MIN_WITHDRAWAL_NAIRA,
  commissionPercent: Math.round((COMMISSION_RANGE_PERCENT.min + COMMISSION_RANGE_PERCENT.max) / 2),
  hasAffiliate: true,
  sales: 1,
} as const
