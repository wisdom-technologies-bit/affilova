import { describe, expect, it } from "vitest"

import {
  classifyDay,
  describeKind,
  PENDING_GRACE_MS,
  RECONCILIATION_ITEM_KINDS,
  type ReconciliationInput,
} from "./reconcile-transactions"

// One day, every class, the boundary of the grace window, and a day with
// nothing on it.

const NOW = new Date("2026-12-04T09:00:00.000Z")
const DAY = "2026-12-03"

function input(overrides: Partial<ReconciliationInput> = {}): ReconciliationInput {
  return {
    day: DAY,
    paystack: [],
    orders: [],
    refundsHere: [],
    refundsAtPaystack: [],
    settlement: null,
    now: NOW,
    ...overrides,
  }
}

describe("classifyDay", () => {
  it("returns nothing for a day with no payments at all", () => {
    expect(classifyDay(input())).toEqual({ checked: 0, items: [] })
  })

  it("says nothing about a matched payment", () => {
    const result = classifyDay(
      input({
        paystack: [
          {
            reference: "afv_match",
            amountKobo: BigInt(1_250_000),
            currency: "NGN",
            status: "success",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
        orders: [
          {
            reference: "afv_match",
            status: "paid",
            amountKobo: BigInt(1_250_000),
            currency: "NGN",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
      }),
    )

    expect(result).toEqual({ checked: 1, items: [] })
  })

  it("flags money Paystack took that we have no paid order for", () => {
    const result = classifyDay(
      input({
        paystack: [
          {
            reference: "afv_orphan",
            amountKobo: BigInt(500_000),
            currency: "NGN",
            status: "success",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
      }),
    )

    expect(result.items).toEqual([
      {
        kind: "paid_at_paystack_not_here",
        reference: "afv_orphan",
        expectedKobo: BigInt(0),
        actualKobo: BigInt(500_000),
      },
    ])
  })

  it("flags an order we never marked paid", () => {
    const result = classifyDay(
      input({
        paystack: [
          {
            reference: "afv_pending",
            amountKobo: BigInt(500_000),
            currency: "NGN",
            status: "success",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
        orders: [
          {
            reference: "afv_pending",
            status: "pending",
            amountKobo: BigInt(500_000),
            currency: "NGN",
            paidAt: null,
          },
        ],
      }),
    )

    expect(result.items.map((item) => item.kind)).toEqual(["paid_at_paystack_not_here"])
  })

  it("leaves a payment inside the thirty minute grace window to reconcile-pending", () => {
    const paidAt = new Date(NOW.getTime() - PENDING_GRACE_MS + 60_000)

    const result = classifyDay(
      input({
        paystack: [
          { reference: "afv_fresh", amountKobo: BigInt(100_000), currency: "NGN", status: "success", paidAt },
        ],
      }),
    )

    expect(result.items).toEqual([])
  })

  it("flags the same payment once the grace window has passed, boundary included", () => {
    const exactly = new Date(NOW.getTime() - PENDING_GRACE_MS)

    const result = classifyDay(
      input({
        paystack: [
          { reference: "afv_old", amountKobo: BigInt(100_000), currency: "NGN", status: "success", paidAt: exactly },
        ],
      }),
    )

    expect(result.items.map((item) => item.kind)).toEqual(["paid_at_paystack_not_here"])
  })

  it("flags a payment with no confirmation time rather than assuming it is fresh", () => {
    const result = classifyDay(
      input({
        paystack: [{ reference: "afv_notime", amountKobo: BigInt(100_000), currency: "NGN", status: "success", paidAt: null }],
      }),
    )

    expect(result.items.map((item) => item.kind)).toEqual(["paid_at_paystack_not_here"])
  })

  it("flags an order we say is paid that Paystack does not list", () => {
    const result = classifyDay(
      input({
        orders: [
          {
            reference: "afv_missing",
            status: "paid",
            amountKobo: BigInt(700_000),
            currency: "NGN",
            paidAt: new Date("2026-12-03T11:00:00.000Z"),
          },
        ],
      }),
    )

    expect(result.items).toEqual([
      {
        kind: "paid_here_absent_at_paystack",
        reference: "afv_missing",
        expectedKobo: BigInt(700_000),
        actualKobo: BigInt(0),
      },
    ])
  })

  it("counts a disputed order as paid on our side", () => {
    const result = classifyDay(
      input({
        orders: [
          {
            reference: "afv_disputed",
            status: "disputed",
            amountKobo: BigInt(700_000),
            currency: "NGN",
            paidAt: new Date("2026-12-03T11:00:00.000Z"),
          },
        ],
      }),
    )

    expect(result.items.map((item) => item.kind)).toEqual(["paid_here_absent_at_paystack"])
  })

  it("does not flag a pending or expired order as paid on our side", () => {
    const result = classifyDay(
      input({
        orders: [
          { reference: "afv_p", status: "pending", amountKobo: BigInt(1), currency: "NGN", paidAt: null },
          { reference: "afv_e", status: "expired", amountKobo: BigInt(1), currency: "NGN", paidAt: null },
          { reference: "afv_f", status: "failed", amountKobo: BigInt(1), currency: "NGN", paidAt: null },
        ],
      }),
    )

    expect(result.items).toEqual([])
  })

  it("flags an amount that differs, with both numbers", () => {
    const result = classifyDay(
      input({
        paystack: [
          {
            reference: "afv_amount",
            amountKobo: BigInt(1_000_000),
            currency: "NGN",
            status: "success",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
        orders: [
          {
            reference: "afv_amount",
            status: "paid",
            amountKobo: BigInt(1_250_000),
            currency: "NGN",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
      }),
    )

    expect(result.items).toEqual([
      {
        kind: "amount_differs",
        reference: "afv_amount",
        expectedKobo: BigInt(1_250_000),
        actualKobo: BigInt(1_000_000),
      },
    ])
  })

  it("flags a currency that differs, once, and not as an amount too", () => {
    const result = classifyDay(
      input({
        paystack: [
          {
            reference: "afv_currency",
            amountKobo: BigInt(1_000_000),
            currency: "USD",
            status: "success",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
        orders: [
          {
            reference: "afv_currency",
            status: "paid",
            amountKobo: BigInt(1_250_000),
            currency: "NGN",
            paidAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ],
      }),
    )

    expect(result.items.map((item) => item.kind)).toEqual(["currency_differs"])
  })

  it("flags a reference Paystack lists twice, with the total it actually took", () => {
    const paidAt = new Date("2026-12-03T10:00:00.000Z")

    const result = classifyDay(
      input({
        paystack: [
          { reference: "afv_twice", amountKobo: BigInt(100_000), currency: "NGN", status: "success", paidAt },
          { reference: "afv_twice", amountKobo: BigInt(100_000), currency: "NGN", status: "success", paidAt },
        ],
        orders: [
          { reference: "afv_twice", status: "paid", amountKobo: BigInt(100_000), currency: "NGN", paidAt },
        ],
      }),
    )

    expect(result.items).toEqual([
      {
        kind: "duplicate_reference",
        reference: "afv_twice",
        expectedKobo: BigInt(100_000),
        actualKobo: BigInt(200_000),
      },
    ])
    // The amount matches, so there is no second complaint about it.
    expect(result.items.some((item) => item.kind === "amount_differs")).toBe(false)
  })

  it("ignores a reference Paystack only lists as abandoned", () => {
    const result = classifyDay(
      input({
        paystack: [
          { reference: "afv_abandoned", amountKobo: BigInt(100_000), currency: "NGN", status: "abandoned", paidAt: null },
        ],
      }),
    )

    expect(result).toEqual({ checked: 0, items: [] })
  })

  it("flags a refund we recorded that Paystack does not show", () => {
    const result = classifyDay(
      input({
        refundsHere: [{ reference: "afv_refund_001", orderReference: "afv_order_1", amountKobo: BigInt(250_000) }],
        refundsAtPaystack: [],
      }),
    )

    expect(result.items).toEqual([
      {
        kind: "refund_not_at_paystack",
        reference: "afv_order_1",
        expectedKobo: BigInt(250_000),
        actualKobo: BigInt(0),
      },
    ])
  })

  it("says nothing about a refund both sides have", () => {
    const result = classifyDay(
      input({
        refundsHere: [{ reference: "afv_refund_001", orderReference: "afv_order_1", amountKobo: BigInt(250_000) }],
        refundsAtPaystack: [{ reference: "afv_refund_001", amountKobo: BigInt(250_000) }],
      }),
    )

    expect(result.items).toEqual([])
  })

  it("records the settled total only when it disagrees", () => {
    const agreeing = classifyDay(
      input({ settlement: { settledKobo: BigInt(9_000), expectedKobo: BigInt(9_000) } }),
    )

    expect(agreeing.items).toEqual([])

    const disagreeing = classifyDay(
      input({ settlement: { settledKobo: BigInt(8_000), expectedKobo: BigInt(9_000) } }),
    )

    expect(disagreeing.items).toEqual([
      {
        kind: "settlement_total",
        reference: DAY,
        expectedKobo: BigInt(9_000),
        actualKobo: BigInt(8_000),
      },
    ])
  })

  it("counts every successful transaction it looked at, matched or not", () => {
    const paidAt = new Date("2026-12-03T10:00:00.000Z")

    const result = classifyDay(
      input({
        paystack: [
          { reference: "a", amountKobo: BigInt(1), currency: "NGN", status: "success", paidAt },
          { reference: "b", amountKobo: BigInt(2), currency: "NGN", status: "success", paidAt },
          { reference: "c", amountKobo: BigInt(3), currency: "NGN", status: "failed", paidAt: null },
        ],
      }),
    )

    expect(result.checked).toBe(2)
  })

  it("keeps every kind inside the list the database accepts", () => {
    for (const kind of RECONCILIATION_ITEM_KINDS) {
      expect(describeKind(kind).length).toBeGreaterThan(10)
    }
  })
})
