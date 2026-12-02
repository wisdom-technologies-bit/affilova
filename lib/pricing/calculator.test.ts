import { describe, expect, it } from "vitest"

import {
  MAX_SALES,
  WITHDRAWAL_INPUT_MAX_NAIRA,
  deriveCalculator,
  firstProblem,
  readCommission,
  readPrice,
  readSales,
  readWithdrawal,
  type CalculatorInput,
} from "./calculator"
import { DEFAULT_SCENARIO, PRICING_RULES, nairaToKoboExact } from "./rules"

function input(overrides: Partial<CalculatorInput> = {}): CalculatorInput {
  return {
    price: String(DEFAULT_SCENARIO.priceNaira),
    commission: String(DEFAULT_SCENARIO.commissionPercent),
    sales: String(DEFAULT_SCENARIO.sales),
    withdrawal: String(DEFAULT_SCENARIO.priceNaira),
    hasAffiliate: DEFAULT_SCENARIO.hasAffiliate,
    ...overrides,
  }
}

describe("the default scenario", () => {
  it("renders three real numbers with no typing at all", () => {
    const view = deriveCalculator(input(), PRICING_RULES)

    expect(firstProblem(view)).toBeNull()
    expect(view.split).toEqual({
      platformFeeKobo: 50_000,
      affiliateCommissionKobo: 215_000,
      vendorNetKobo: 235_000,
    })
    expect(view.totals).toEqual({ vendorKobo: 235_000, affiliateKobo: 215_000, platformKobo: 50_000 })
  })

  it("says the split in one sentence, for one sale", () => {
    const view = deriveCalculator(input(), PRICING_RULES)

    expect(view.summary).toBe(
      "For 1 sale: you receive ₦2,350, affiliates earn ₦2,150, Affilova's fee is ₦500.",
    )
  })

  it("multiplies every part by the number of sales, and still adds up", () => {
    const view = deriveCalculator(input({ sales: "3" }), PRICING_RULES)
    const totals = view.totals

    expect(totals).not.toBeNull()
    expect(totals!.vendorKobo + totals!.affiliateKobo + totals!.platformKobo).toBe(1_500_000)
    expect(view.summary).toContain("For 3 sales:")
  })
})

describe("reading the price", () => {
  it("accepts a plain number, a grouped number and kobo", () => {
    expect(readPrice("5000", PRICING_RULES).kobo).toBe(500_000)
    expect(readPrice("5,000", PRICING_RULES).kobo).toBe(500_000)
    expect(readPrice("5000.50", PRICING_RULES).kobo).toBe(500_050)
    expect(readPrice(" 5000 ", PRICING_RULES).kobo).toBe(500_000)
  })

  it("refuses a price outside the catalog's range with a message that says the range", () => {
    for (const value of ["99", "0", "10000001", "-5000", ""]) {
      const read = readPrice(value, PRICING_RULES)

      expect(read.kobo, value).toBeNull()
      expect(read.error, value).toBe("Enter a price between ₦100 and ₦10,000,000.")
    }
  })

  it("refuses letters, exponents and more than two decimals without throwing", () => {
    for (const value of ["abc", "1e9", "5000.123", "5,00", "1 000"]) {
      expect(() => readPrice(value, PRICING_RULES)).not.toThrow()
      expect(readPrice(value, PRICING_RULES).kobo, value).toBeNull()
    }
  })

  it("accepts both ends of the range", () => {
    expect(readPrice("100", PRICING_RULES).kobo).toBe(10_000)
    expect(readPrice("10000000", PRICING_RULES).kobo).toBe(1_000_000_000)
  })
})

describe("reading the commission", () => {
  it("accepts the ends of the range and a value in between", () => {
    expect(readCommission("5", PRICING_RULES).bps).toBe(500)
    expect(readCommission("80", PRICING_RULES).bps).toBe(8000)
    expect(readCommission("43", PRICING_RULES).bps).toBe(4300)
  })

  it("refuses a fraction, because the product form asks for a whole number", () => {
    expect(readCommission("22.5", PRICING_RULES).bps).toBeNull()
    expect(readCommission("22.5", PRICING_RULES).error).toBe("Enter a commission between 5% and 80%.")
  })

  it("refuses a commission outside the range the vendor may set", () => {
    for (const value of ["4", "81", "0", ""]) {
      const read = readCommission(value, PRICING_RULES)

      expect(read.bps, value).toBeNull()
      expect(read.error, value).toBe("Enter a commission between 5% and 80%.")
    }
  })

  it("ignores the commission when the sale has no affiliate", () => {
    const view = deriveCalculator(input({ commission: "999", hasAffiliate: false }), PRICING_RULES)

    expect(view.commissionError).toBeNull()
    expect(view.split).toEqual({
      platformFeeKobo: 50_000,
      affiliateCommissionKobo: 0,
      vendorNetKobo: 450_000,
    })
  })
})

describe("reading the number of sales", () => {
  it("accepts 1 and the maximum", () => {
    expect(readSales("1").sales).toBe(1)
    expect(readSales(String(MAX_SALES)).sales).toBe(MAX_SALES)
  })

  it("refuses zero, the maximum plus one and a fraction", () => {
    for (const value of ["0", "1001", "2.5", "", "-3"]) {
      expect(readSales(value).sales, value).toBeNull()
      expect(readSales(value).error).toBe("Enter a number of sales from 1 to 1000.")
    }
  })
})

describe("reading the withdrawal", () => {
  it("computes the fee and what arrives in the bank", () => {
    const read = readWithdrawal("5000", PRICING_RULES)

    expect(read.error).toBeNull()
    expect(read.result).toEqual({ ok: true, amountKobo: 500_000, feeKobo: 10_000, netKobo: 490_000 })
  })

  it("refuses an amount below the minimum with a message that names it", () => {
    const read = readWithdrawal("4999", PRICING_RULES)

    expect(read.result).toBeNull()
    expect(read.error).toBe("Enter at least ₦5,000 to withdraw.")
  })

  it("accepts a large withdrawal and applies the cap", () => {
    const read = readWithdrawal("250000", PRICING_RULES)

    expect(read.result).toEqual({ ok: true, amountKobo: 25_000_000, feeKobo: 200_000, netKobo: 24_800_000 })
  })

  it("refuses an amount beyond the field's ceiling without throwing", () => {
    const read = readWithdrawal(String(WITHDRAWAL_INPUT_MAX_NAIRA + 1), PRICING_RULES)

    expect(read.result).toBeNull()
    expect(read.error).toBe("Enter an amount from ₦5,000.")
  })
})

describe("invalid input never throws and never leaves a stale figure", () => {
  it("returns a message instead of a split", () => {
    for (const price of ["", "abc", "-1", "0", "99999999", "1e12", "5.123"]) {
      expect(() => deriveCalculator(input({ price }), PRICING_RULES)).not.toThrow()

      const view = deriveCalculator(input({ price }), PRICING_RULES)

      expect(view.split, price).toBeNull()
      expect(view.totals, price).toBeNull()
      expect(view.summary, price).toBe("")
      expect(firstProblem(view), price).not.toBeNull()
    }
  })

  it("handles very large values with exact integers and no scientific notation", () => {
    const view = deriveCalculator(
      input({ price: "10000000", sales: String(MAX_SALES), commission: "80" }),
      PRICING_RULES,
    )

    expect(view.totals).toEqual({
      vendorKobo: 100_000_000_000,
      affiliateKobo: 800_000_000_000,
      platformKobo: 100_000_000_000,
    })
    expect(view.summary).toContain("₦1,000,000,000")
    expect(view.summary).not.toMatch(/e\+|NaN|Infinity/)
  })

  it("takes the price range from the rules, not from a literal", () => {
    const read = readPrice("5000", { ...PRICING_RULES, priceMinKobo: 600_000 })

    expect(read.error).toBe("Enter a price between ₦6,000 and ₦10,000,000.")
  })
})

describe("the rules the page passes in", () => {
  it("are whole numbers of kobo and basis points", () => {
    expect(nairaToKoboExact(5_000)).toBe(500_000)
    expect(PRICING_RULES.platformFeeBps).toBe(1000)
    expect(PRICING_RULES.commissionMinBps).toBe(500)
    expect(PRICING_RULES.commissionMaxBps).toBe(8000)
    expect(PRICING_RULES.withdrawal).toEqual({
      minimumKobo: 500_000,
      feeBps: 200,
      feeMinKobo: 5_000,
      feeCapKobo: 200_000,
    })
  })
})
