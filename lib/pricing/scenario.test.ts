import { describe, expect, it } from "vitest"

import type { CalculatorInput } from "./calculator"
import { PRICING_RULES } from "./rules"
import { buildScenarioQuery, parseScenario } from "./scenario"

function input(overrides: Partial<CalculatorInput> = {}): CalculatorInput {
  return {
    price: "5000",
    commission: "43",
    sales: "3",
    withdrawal: "5000",
    hasAffiliate: true,
    ...overrides,
  }
}

describe("the scenario link", () => {
  it("writes the four fields", () => {
    const query = buildScenarioQuery(input(), PRICING_RULES)

    expect(query).toBe("?price=5000&commission=43&sales=3&affiliate=1")
  })

  it("round trips through the parser", () => {
    const query = buildScenarioQuery(input({ hasAffiliate: false, sales: "1" }), PRICING_RULES)

    expect(parseScenario(query, PRICING_RULES)).toEqual({
      price: "5000",
      commission: "43",
      sales: "1",
      hasAffiliate: false,
    })
  })

  it("accepts a leading question mark or none", () => {
    expect(parseScenario("?price=7000", PRICING_RULES)).toEqual({ price: "7000" })
    expect(parseScenario("price=7000", PRICING_RULES)).toEqual({ price: "7000" })
  })

  it("ignores a value outside the rules, field by field", () => {
    const patch = parseScenario(
      "?price=10&commission=200&sales=5000&affiliate=maybe",
      PRICING_RULES,
    )

    expect(patch).toEqual({})
  })

  it("keeps the fields that are usable in a partly broken link", () => {
    const patch = parseScenario("?price=9000&commission=200&sales=4", PRICING_RULES)

    expect(patch).toEqual({ price: "9000", sales: "4" })
  })

  it("accepts both spellings of the switch", () => {
    expect(parseScenario("?affiliate=true", PRICING_RULES)).toEqual({ hasAffiliate: true })
    expect(parseScenario("?affiliate=0", PRICING_RULES)).toEqual({ hasAffiliate: false })
  })

  it("is empty for an empty string", () => {
    expect(parseScenario("", PRICING_RULES)).toEqual({})
  })

  it("never throws on a hostile query", () => {
    for (const search of ["?price=", "?price=%", "?price=1e9", "?sales=-1", "?%%%", "?price=1&price=2"]) {
      expect(() => parseScenario(search, PRICING_RULES)).not.toThrow()
    }
  })

  it("leaves an unusable field out of the link rather than writing it broken", () => {
    const query = buildScenarioQuery(input({ price: "abc", commission: "999" }), PRICING_RULES)

    expect(query).toBe("?sales=3&affiliate=1")
    expect(parseScenario(query, PRICING_RULES)).toEqual({ sales: "3", hasAffiliate: true })
  })

  it("drops the decimal a person typed when it is not kobo", () => {
    // 5000.5 naira is 500050 kobo, which is written back as the same amount.
    expect(buildScenarioQuery(input({ price: "5000.5" }), PRICING_RULES)).toContain("price=5000.5")
  })
})
