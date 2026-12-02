// What the fee calculator does, without React.
//
// The component in components/public/fee-calculator.tsx owns the fields and the
// live region; every decision about whether a typed value is usable lives here,
// so the rules can be tested without a DOM and the same answer applies however
// the fields are wired.
//
// Three promises this module keeps:
//
//   * nothing throws. A half-typed price, a letter, an exponent or a number with
//     more digits than a person would ever type all come back as a message that
//     says how to fix it.
//   * nothing is a float. A price is parsed into integer kobo and the split is
//     computed by lib/pricing/fees.ts, the same arithmetic the database runs.
//   * the rules are arguments. Nothing here reads lib/site-config.ts: the page
//     passes the same constants it prints, so the example can never disagree
//     with the fee table beside it.

import { formatNaira, parseNairaToKobo } from "@/lib/catalog/money"
import { formatNairaWhole } from "@/lib/site-config"

import { computeSplit, computeWithdrawalFee, percentToBps, type Split, type WithdrawalResult } from "./fees"
import type { PublicPricingRules } from "./rules"

/**
 * The largest amount the withdrawal field accepts.
 *
 * Not a rule of the product: a ceiling on the input so a typed number stays an
 * exact integer in JavaScript. A withdrawal of a billion naira is far above
 * anything this product will see, and refusing the keystroke that would make the
 * arithmetic inexact is better than showing an approximate answer.
 */
export const WITHDRAWAL_INPUT_MAX_NAIRA = 1_000_000_000

/** The most sales the example will multiply by. */
export const MAX_SALES = 1000

/** Everything the fields hold, exactly as the person typed it. */
export interface CalculatorInput {
  price: string
  commission: string
  sales: string
  withdrawal: string
  hasAffiliate: boolean
}

/** What the page renders, derived from the input and the rules. */
export interface CalculatorView {
  priceKobo: number | null
  priceError: string | null
  commissionBps: number | null
  commissionPercent: number | null
  commissionError: string | null
  sales: number | null
  salesError: string | null
  withdrawal: WithdrawalResult | null
  withdrawalError: string | null
  /** The split of one sale, or null while a field it needs is not usable. */
  split: Split | null
  /** Every part multiplied by the number of sales. */
  totals: { vendorKobo: number; affiliateKobo: number; platformKobo: number } | null
  /** The visible sentence, and the one the live region reads out. */
  summary: string
}

function parseWholePercent(input: string): number | null {
  const trimmed = input.trim()

  // A whole number, because that is what the product form asks a vendor for:
  // "A whole number from 5 to 80."
  if (trimmed === "" || !/^\d{1,3}$/.test(trimmed)) {
    return null
  }

  const value = Number(trimmed)

  return Number.isFinite(value) ? value : null
}

/**
 * The price, as kobo, or the sentence that says what to type instead.
 *
 * The range is the catalog's own: a product cannot be listed for less than
 * PRICE_MIN_KOBO or more than PRICE_MAX_KOBO, so an example outside it would be
 * an example of something the product does not do.
 */
export function readPrice(
  input: string,
  rules: PublicPricingRules,
): { kobo: number | null; error: string | null } {
  const range = `Enter a price between ${formatNairaWhole(rules.priceMinKobo / 100)} and ${formatNairaWhole(rules.priceMaxKobo / 100)}.`
  const kobo = parseNairaToKobo(input, rules.priceMaxKobo / 100)

  if (kobo === null || kobo < rules.priceMinKobo) {
    return { kobo: null, error: range }
  }

  return { kobo, error: null }
}

/** The commission, as basis points, or the sentence that names the range. */
export function readCommission(
  input: string,
  rules: PublicPricingRules,
): { bps: number | null; percent: number | null; error: string | null } {
  const min = rules.commissionMinBps / 100
  const max = rules.commissionMaxBps / 100
  const message = `Enter a commission between ${min}% and ${max}%.`
  const percent = parseWholePercent(input)

  if (percent === null) {
    return { bps: null, percent: null, error: message }
  }

  const bps = percentToBps(percent)

  if (bps === null || bps < rules.commissionMinBps || bps > rules.commissionMaxBps) {
    return { bps: null, percent, error: message }
  }

  return { bps, percent, error: null }
}

/** The number of sales: a whole number from 1 to MAX_SALES. */
export function readSales(input: string): { sales: number | null; error: string | null } {
  const message = `Enter a number of sales from 1 to ${MAX_SALES}.`
  const trimmed = input.trim()

  if (trimmed === "" || !/^\d{1,4}$/.test(trimmed)) {
    return { sales: null, error: message }
  }

  const sales = Number(trimmed)

  if (sales < 1 || sales > MAX_SALES) {
    return { sales: null, error: message }
  }

  return { sales, error: null }
}

/** The withdrawal amount and its fee, or the sentence that says the minimum. */
export function readWithdrawal(
  input: string,
  rules: PublicPricingRules,
): { result: WithdrawalResult | null; error: string | null } {
  const minimum = formatNairaWhole(rules.withdrawal.minimumKobo / 100)
  const kobo = parseNairaToKobo(input, WITHDRAWAL_INPUT_MAX_NAIRA)

  if (kobo === null) {
    return { result: null, error: `Enter an amount from ${minimum}.` }
  }

  const result = computeWithdrawalFee(kobo, rules.withdrawal)

  if (!result.ok) {
    return {
      result: null,
      error:
        result.reason === "below_minimum"
          ? `Enter at least ${minimum} to withdraw.`
          : `Enter an amount from ${minimum}.`,
    }
  }

  return { result, error: null }
}

function salesWord(count: number): string {
  return count === 1 ? "sale" : "sales"
}

/**
 * The whole view, from the fields as typed.
 *
 * The summary is empty while a number the sentence needs is not usable, so the
 * live region never reads a figure built from a half-typed value.
 */
export function deriveCalculator(input: CalculatorInput, rules: PublicPricingRules): CalculatorView {
  const price = readPrice(input.price, rules)
  const commission = readCommission(input.commission, rules)
  const sales = readSales(input.sales)
  const withdrawal = readWithdrawal(input.withdrawal, rules)

  const needsCommission = input.hasAffiliate
  const commissionUsable = needsCommission ? commission.bps !== null : true

  const split =
    price.kobo !== null && commissionUsable
      ? computeSplit(price.kobo, {
          platformFeeBps: rules.platformFeeBps,
          commissionBps: commission.bps ?? 0,
          hasAffiliate: input.hasAffiliate,
        })
      : null

  const totals =
    split !== null && sales.sales !== null
      ? {
          vendorKobo: split.vendorNetKobo * sales.sales,
          affiliateKobo: split.affiliateCommissionKobo * sales.sales,
          platformKobo: split.platformFeeKobo * sales.sales,
        }
      : null

  let summary = ""

  if (totals !== null && sales.sales !== null) {
    summary = `For ${sales.sales} ${salesWord(sales.sales)}: you receive ${formatNaira(totals.vendorKobo)}, affiliates earn ${formatNaira(totals.affiliateKobo)}, Affilova's fee is ${formatNaira(totals.platformKobo)}.`
  }

  return {
    priceKobo: price.kobo,
    priceError: price.error,
    commissionBps: commission.bps,
    commissionPercent: commission.percent,
    commissionError: needsCommission ? commission.error : null,
    sales: sales.sales,
    salesError: sales.error,
    withdrawal: withdrawal.result,
    withdrawalError: withdrawal.error,
    split,
    totals,
    summary,
  }
}

/**
 * The first message a person has to act on, in the order the fields appear.
 *
 * The results panel shows this instead of a figure while a field is unusable, so
 * a half-typed price never leaves a stale total on the screen.
 */
export function firstProblem(view: CalculatorView): string | null {
  return view.priceError ?? view.commissionError ?? view.salesError ?? null
}
