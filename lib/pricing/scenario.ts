// The scenario link: what "Copy this scenario" writes, and what the page reads
// back on load.
//
// Four short parameters, so a person can send a colleague the exact example they
// are looking at:
//
//   /pricing?price=5000&commission=43&affiliate=1&sales=3
//
// The page stays static. It does not read the query on the server, because that
// would make every scenario URL a fresh render; the calculator reads
// window.location.search once, after load, and fills the fields in. A link with
// a value outside the rules is ignored field by field rather than refused
// whole, so a truncated link still shows the rest of the example.
//
// Everything here is pure and takes the rules as an argument, so the same
// validation runs on the way in and on the way out.

import { parseNairaToKobo } from "@/lib/catalog/money"

import { MAX_SALES, readCommission, readSales, type CalculatorInput } from "./calculator"
import type { PublicPricingRules } from "./rules"

export const SCENARIO_PARAMS = {
  price: "price",
  commission: "commission",
  affiliate: "affiliate",
  sales: "sales",
} as const

/**
 * A partial scenario read from a query string.
 *
 * Only the fields that survived validation are present: an absent key means "the
 * link said nothing usable about this field", not "set it to empty".
 */
export type ScenarioPatch = Partial<
  Pick<CalculatorInput, "price" | "commission" | "sales" | "hasAffiliate">
>

function readAffiliate(value: string | null): boolean | undefined {
  if (value === "1" || value === "true") {
    return true
  }

  if (value === "0" || value === "false") {
    return false
  }

  return undefined
}

/** What a query string says, with every unusable value left out. */
export function parseScenario(search: string, rules: PublicPricingRules): ScenarioPatch {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
  const patch: ScenarioPatch = {}

  const price = params.get(SCENARIO_PARAMS.price)
  if (price !== null) {
    const kobo = parseNairaToKobo(price, rules.priceMaxKobo / 100)
    if (kobo !== null && kobo >= rules.priceMinKobo) {
      // The value is written back as the digits a person would type, so the
      // field never shows a separator the parser would have to strip again.
      patch.price = String(kobo / 100)
    }
  }

  const commission = params.get(SCENARIO_PARAMS.commission)
  if (commission !== null) {
    const read = readCommission(commission, rules)
    if (read.bps !== null && read.percent !== null) {
      patch.commission = String(read.percent)
    }
  }

  const sales = params.get(SCENARIO_PARAMS.sales)
  if (sales !== null) {
    const read = readSales(sales)
    if (read.sales !== null) {
      patch.sales = String(read.sales)
    }
  }

  const affiliate = readAffiliate(params.get(SCENARIO_PARAMS.affiliate))
  if (affiliate !== undefined) {
    patch.hasAffiliate = affiliate
  }

  return patch
}

/**
 * The query string for the scenario on screen.
 *
 * A value that is not usable is left out rather than written as a broken link:
 * the link always opens the example the sender could see working.
 */
export function buildScenarioQuery(input: CalculatorInput, rules: PublicPricingRules): string {
  const params = new URLSearchParams()

  const price = parseNairaToKobo(input.price, rules.priceMaxKobo / 100)
  if (price !== null && price >= rules.priceMinKobo) {
    params.set(SCENARIO_PARAMS.price, String(price / 100))
  }

  const commission = readCommission(input.commission, rules)
  if (commission.percent !== null && commission.bps !== null) {
    params.set(SCENARIO_PARAMS.commission, String(commission.percent))
  }

  const sales = readSales(input.sales)
  if (sales.sales !== null) {
    params.set(SCENARIO_PARAMS.sales, String(Math.min(sales.sales, MAX_SALES)))
  }

  params.set(SCENARIO_PARAMS.affiliate, input.hasAffiliate ? "1" : "0")

  return `?${params.toString()}`
}
