import { describe, expect, it } from "vitest"

import {
  bpsToPercent,
  computeSplit,
  computeWithdrawalFee,
  percentToBps,
  type WithdrawalRules,
} from "./fees"
import { SPLIT_CASES_FROM_SQL, WITHDRAWAL_CASES_FROM_SQL } from "./parity.fixture"

// The rules the database seeds, written out here so the withdrawal cases have
// something to run against. lib/pricing/rules.ts builds the same object from
// lib/site-config.ts for the pages; this file stays independent of the
// environment so a change to a constant cannot hide a change in the arithmetic.
const WITHDRAWAL: WithdrawalRules = {
  minimumKobo: 500_000,
  feeBps: 200,
  feeMinKobo: 5_000,
  feeCapKobo: 200_000,
}

/** A deterministic generator, so a failure is reproducible from the seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe("computeSplit matches the database", () => {
  it.each(SPLIT_CASES_FROM_SQL)("case $id: $priceKobo kobo", (record) => {
    const split = computeSplit(record.priceKobo, {
      platformFeeBps: record.platformFeeBps,
      commissionBps: record.commissionBps,
      hasAffiliate: record.hasAffiliate,
    })

    expect(split).toEqual({
      platformFeeKobo: record.platformFeeKobo,
      affiliateCommissionKobo: record.affiliateCommissionKobo,
      vendorNetKobo: record.vendorNetKobo,
    })
  })

  it("charges nothing on a one kobo sale, and the vendor keeps the kobo", () => {
    const split = computeSplit(1, { platformFeeBps: 1000, commissionBps: 8000, hasAffiliate: true })

    expect(split).toEqual({ platformFeeKobo: 0, affiliateCommissionKobo: 0, vendorNetKobo: 1 })
  })

  it("gives the vendor the rounding, so the three parts are exact", () => {
    // 999 kobo at 10% and 33.33%: both shares floor, the vendor takes the rest.
    const split = computeSplit(999, { platformFeeBps: 1000, commissionBps: 3333, hasAffiliate: true })

    expect(split.platformFeeKobo + split.affiliateCommissionKobo + split.vendorNetKobo).toBe(999)
    expect(split.platformFeeKobo).toBe(99)
    expect(split.affiliateCommissionKobo).toBe(332)
    expect(split.vendorNetKobo).toBe(568)
  })

  it("ignores the commission when there is no affiliate", () => {
    for (const commissionBps of [0, 500, 5000, 8000]) {
      const split = computeSplit(500_000, { platformFeeBps: 1000, commissionBps, hasAffiliate: false })

      expect(split.affiliateCommissionKobo, String(commissionBps)).toBe(0)
      expect(split.vendorNetKobo).toBe(450_000)
    }
  })

  it("gives the whole maximum price to the affiliate at the maximum commission", () => {
    const split = computeSplit(1_000_000_000, {
      platformFeeBps: 0,
      commissionBps: 10_000,
      hasAffiliate: true,
    })

    expect(split).toEqual({
      platformFeeKobo: 0,
      affiliateCommissionKobo: 1_000_000_000,
      vendorNetKobo: 0,
    })
  })

  it("refuses a split the price cannot cover, rather than a negative vendor line", () => {
    expect(() =>
      computeSplit(1_000_000_000, { platformFeeBps: 1000, commissionBps: 10_000, hasAffiliate: true }),
    ).toThrow("invalid_split")
  })

  it("refuses an invalid split the way the database does", () => {
    expect(() => computeSplit(-1, { platformFeeBps: 1000, commissionBps: 0, hasAffiliate: false })).toThrow(
      "invalid_split",
    )
    expect(() => computeSplit(1.5, { platformFeeBps: 1000, commissionBps: 0, hasAffiliate: false })).toThrow(
      "invalid_split",
    )
    expect(() => computeSplit(100, { platformFeeBps: 10_001, commissionBps: 0, hasAffiliate: false })).toThrow(
      "invalid_split",
    )
    expect(() => computeSplit(100, { platformFeeBps: 1000, commissionBps: 10_001, hasAffiliate: true })).toThrow(
      "invalid_split",
    )
    // Both shares together exceed the price.
    expect(() => computeSplit(1_000, { platformFeeBps: 9_000, commissionBps: 9_000, hasAffiliate: true })).toThrow(
      "invalid_split",
    )
  })

  it("keeps the three parts exact and non-negative over 2,000 random inputs", () => {
    const random = mulberry32(20261202)

    for (let index = 0; index < 2_000; index += 1) {
      const priceKobo = Math.floor(random() * 1_000_000_001)
      // A platform fee up to 10% and a commission up to 80%: the range the
      // product allows, so the split is always payable.
      const platformFeeBps = Math.floor(random() * 1_001)
      const commissionBps = Math.floor(random() * 8_001)
      const hasAffiliate = random() < 0.5

      const split = computeSplit(priceKobo, { platformFeeBps, commissionBps, hasAffiliate })

      expect(split.platformFeeKobo).toBeGreaterThanOrEqual(0)
      expect(split.affiliateCommissionKobo).toBeGreaterThanOrEqual(0)
      expect(split.vendorNetKobo).toBeGreaterThanOrEqual(0)
      expect(split.platformFeeKobo + split.affiliateCommissionKobo + split.vendorNetKobo).toBe(priceKobo)
    }
  })
})

describe("computeWithdrawalFee matches the database", () => {
  it.each(WITHDRAWAL_CASES_FROM_SQL)("case $id: $amountKobo kobo", (record) => {
    const result = computeWithdrawalFee(record.amountKobo, WITHDRAWAL)

    if (record.feeKobo === null) {
      expect(result).toEqual({ ok: false, reason: "below_minimum" })
      return
    }

    expect(result).toEqual({
      ok: true,
      amountKobo: record.amountKobo,
      feeKobo: record.feeKobo,
      netKobo: record.amountKobo - record.feeKobo,
    })
  })

  it("refuses the amount below the minimum, and the one at zero", () => {
    expect(computeWithdrawalFee(499_999, WITHDRAWAL)).toEqual({ ok: false, reason: "below_minimum" })
    expect(computeWithdrawalFee(0, WITHDRAWAL)).toEqual({ ok: false, reason: "invalid_amount" })
    expect(computeWithdrawalFee(-5_000, WITHDRAWAL)).toEqual({ ok: false, reason: "invalid_amount" })
  })

  it("charges the floor when the percentage would be smaller", () => {
    // With a floor of 5,000 kobo, a 2% fee on 100,000 kobo is 2,000 and is lifted
    // to the floor. The product's own minimum withdrawal is above the point where
    // that happens, so this rule is a guard rather than a price anybody pays
    // today: the table on /pricing shows real fees at the real minimum.
    const rules: WithdrawalRules = { ...WITHDRAWAL, minimumKobo: 10_000 }
    const result = computeWithdrawalFee(100_000, rules)

    expect(result).toEqual({ ok: true, amountKobo: 100_000, feeKobo: 5_000, netKobo: 95_000 })
  })

  it("charges the cap once 2% would be larger", () => {
    const atCap = computeWithdrawalFee(10_000_000, WITHDRAWAL)
    const above = computeWithdrawalFee(50_000_000, WITHDRAWAL)

    expect(atCap.ok && atCap.feeKobo).toBe(200_000)
    expect(above.ok && above.feeKobo).toBe(200_000)
    expect(above.ok && above.netKobo).toBe(49_800_000)
  })

  it("takes the percentage, not the floor, at the minimum withdrawal", () => {
    // 2% of 5,000 naira is 100 naira, which is above the 50 naira floor.
    const result = computeWithdrawalFee(WITHDRAWAL.minimumKobo, WITHDRAWAL)

    expect(result.ok && result.feeKobo).toBe(10_000)
  })
})

describe("percentages", () => {
  it("reads a percentage as basis points", () => {
    expect(percentToBps(10)).toBe(1000)
    expect(percentToBps(22.5)).toBe(2250)
    expect(percentToBps(0)).toBe(0)
    expect(percentToBps(80)).toBe(8000)
  })

  it("refuses a percentage that cannot be stored", () => {
    expect(percentToBps(22.505)).toBeNull()
    expect(percentToBps(-1)).toBeNull()
    expect(percentToBps(101)).toBeNull()
    expect(percentToBps(Number.NaN)).toBeNull()
  })

  it("writes basis points back as a percentage", () => {
    expect(bpsToPercent(2250)).toBe(22.5)
    expect(bpsToPercent(1000)).toBe(10)
  })
})
