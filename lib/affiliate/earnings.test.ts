import { describe, expect, it } from "vitest"

import { earningsPerSaleKobo, earningsPerSaleSentence } from "./earnings"

// The one derivation the marketplace makes, case by case.
//
// The rounding rule is the point of the table. A commission is paid in whole
// kobo and this rounds down, so the figure on a card can be one kobo short of
// the exact value and can never be one kobo over it. Each row below states the
// exact product, the kobo it rounds to, and the sentence a person reads.

const CASES: readonly {
  why: string
  priceKobo: number
  commissionBps: number
  kobo: number
  sentence: string | null
}[] = [
  {
    why: "a whole naira, no rounding needed: ₦8,500 at 20%",
    priceKobo: 850_000,
    commissionBps: 2_000,
    kobo: 170_000,
    sentence: "You earn ₦1,700 on each sale at full price",
  },
  {
    why: "a quarter of a naira stays whole: ₦2,500 at 25%",
    priceKobo: 250_000,
    commissionBps: 2_500,
    kobo: 62_500,
    sentence: "You earn ₦625 on each sale at full price",
  },
  {
    why: "one kobo of kobo is dropped: 3,333 kobo at 30% is 999.9",
    priceKobo: 3_333,
    commissionBps: 3_000,
    kobo: 999,
    sentence: "You earn ₦9.99 on each sale at full price",
  },
  {
    why: "half a kobo rounds down, not up: 15 kobo at 50% is 7.5",
    priceKobo: 15,
    commissionBps: 5_000,
    kobo: 7,
    sentence: "You earn ₦0.07 on each sale at full price",
  },
  {
    why: "a fraction smaller than a kobo is zero, and the sentence goes away",
    priceKobo: 1,
    commissionBps: 1,
    kobo: 0,
    sentence: null,
  },
  {
    why: "the largest price the product allows, at the largest commission",
    priceKobo: 1_000_000_000,
    commissionBps: 8_000,
    kobo: 800_000_000,
    sentence: "You earn ₦8,000,000 on each sale at full price",
  },
  {
    why: "a fractional basis point still rounds down once",
    priceKobo: 100_000,
    commissionBps: 1_234,
    kobo: 12_340,
    sentence: "You earn ₦123.40 on each sale at full price",
  },
  {
    why: "a price of zero pays nothing",
    priceKobo: 0,
    commissionBps: 2_500,
    kobo: 0,
    sentence: null,
  },
  {
    why: "a commission of zero pays nothing",
    priceKobo: 850_000,
    commissionBps: 0,
    kobo: 0,
    sentence: null,
  },
  {
    why: "a negative stored value is treated as nothing rather than as a debt",
    priceKobo: -850_000,
    commissionBps: 2_500,
    kobo: 0,
    sentence: null,
  },
  {
    why: "a value that is not a number cannot produce a figure",
    priceKobo: Number.NaN,
    commissionBps: 2_500,
    kobo: 0,
    sentence: null,
  },
]

describe("earnings per sale at full price", () => {
  for (const row of CASES) {
    it(`${row.why}`, () => {
      expect(earningsPerSaleKobo(row.priceKobo, row.commissionBps)).toBe(row.kobo)
      expect(earningsPerSaleSentence(row.priceKobo, row.commissionBps)).toBe(row.sentence)
    })
  }

  it("always returns a whole number of kobo", () => {
    for (let bps = 1; bps <= 8_000; bps += 137) {
      const kobo = earningsPerSaleKobo(123_457, bps)

      expect(Number.isInteger(kobo)).toBe(true)
    }
  })

  it("never rounds a figure above the exact value", () => {
    for (let price = 1; price < 5_000; price += 7) {
      for (const bps of [1, 999, 2_500, 3_333, 7_999]) {
        const exact = (price * bps) / 10_000
        const kobo = earningsPerSaleKobo(price, bps)

        expect(kobo).toBeLessThanOrEqual(exact)
        expect(exact - kobo).toBeLessThan(1)
      }
    }
  })

  it("is the plain product divided by ten thousand, floored", () => {
    for (const [price, bps] of [
      [1, 1],
      [850_000, 2_500],
      [999_999, 7_777],
      [1_000_000_000, 8_000],
    ] as const) {
      expect(earningsPerSaleKobo(price, bps)).toBe(Math.floor((price * bps) / 10_000))
    }
  })
})
