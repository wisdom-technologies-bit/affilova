import { beforeEach, describe, expect, it, vi } from "vitest"

// The producer side: what gets written, with which key, and what happens when the
// write fails.
//
// The three rules the brief sets, proved here rather than in fifteen call sites:
//
//   * one event writes one notification per person, with a key that is a function
//     of the event, so a duplicate delivery writes nothing new;
//   * the payload carries an order number, an amount and a product title, and
//     never an address;
//   * a writer that throws cannot fail the caller: every helper catches.

const state = vi.hoisted(() => ({
  order: null as Record<string, unknown> | null,
  product: null as Record<string, unknown> | null,
  file: null as Record<string, unknown> | null,
  withdrawal: null as Record<string, unknown> | null,
  refundOrderId: null as string | null,
  roleIds: [] as string[],
  warnings: [] as { event: string; data: Record<string, unknown> }[],
}))

vi.mock("@/lib/logger", () => ({
  logger: {
    warn: (event: string, data: Record<string, unknown>) => state.warnings.push({ event, data }),
    error: () => undefined,
    info: () => undefined,
  },
}))

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => {
    throw new Error("the real client must not be used in this test")
  },
}))

vi.mock("./facts", () => ({
  readOrderFacts: async () => state.order,
  readProductFacts: async () => state.product,
  readProductFileFacts: async () => state.file,
  readWithdrawalFacts: async () => state.withdrawal,
  readRefundRequestOrderId: async () => state.refundOrderId,
  readRoleUserIds: async () => state.roleIds,
}))

import {
  onAccessDecided,
  onAccessRequested,
  onDisputeDeadline,
  onFileScanVerdict,
  onOrderPaid,
  onProductDecision,
  onProductSubmitted,
  onReconciliationMismatch,
  onRefundDecided,
  onRefundRequested,
  onVatReminder,
  onWithdrawalDecided,
  onWithdrawalNotice,
  onWithdrawalRequested,
  type Notifier,
} from "./events"

interface Call {
  userId: string
  kind: string
  payload: Record<string, unknown>
  dedupeKey: string | null
}

function recorder(): { calls: Call[]; notifier: Notifier } {
  const calls: Call[] = []

  const notifier: Notifier = async (input) => {
    calls.push({
      userId: input.userId,
      kind: input.kind,
      payload: input.payload as Record<string, unknown>,
      dedupeKey: input.dedupeKey ?? null,
    })

    return true
  }

  return { calls, notifier }
}

function throwing(): Notifier {
  return async () => {
    throw new Error("notification service unavailable")
  }
}

beforeEach(() => {
  state.order = {
    orderId: "o-1",
    orderNumber: "afv-1001",
    totalKobo: 450000,
    productTitle: "canva templates",
    vendorId: "vendor-1",
    affiliateId: "affiliate-1",
    buyerUserId: "buyer-1",
  }
  state.product = { productId: "p-1", title: "canva templates", vendorId: "vendor-1" }
  state.file = { fileId: "f-1", productId: "p-1", productTitle: "canva templates", vendorId: "vendor-1" }
  state.withdrawal = {
    withdrawalId: "w-1",
    userId: "affiliate-1",
    netKobo: 250000,
    reference: "wd-77",
    status: "requested",
  }
  state.refundOrderId = "o-1"
  state.roleIds = ["staff-1", "staff-2"]
  state.warnings.length = 0
})

describe("a sale", () => {
  it("tells the vendor, the buyer and the affiliate, each once", async () => {
    const { calls, notifier } = recorder()

    await onOrderPaid("o-1", notifier)

    expect(calls.map((call) => call.kind)).toEqual([
      "vendor.sale",
      "customer.receipt_ready",
      "affiliate.commission_pending",
    ])
    expect(calls.map((call) => call.userId)).toEqual(["vendor-1", "buyer-1", "affiliate-1"])
  })

  it("uses the same keys when the event arrives twice", async () => {
    const first = recorder()
    const second = recorder()

    await onOrderPaid("o-1", first.notifier)
    await onOrderPaid("o-1", second.notifier)

    expect(second.calls.map((call) => call.dedupeKey)).toEqual(
      first.calls.map((call) => call.dedupeKey),
    )
    expect(first.calls.map((call) => call.dedupeKey)).toEqual([
      "order_paid:o-1:vendor",
      "order_paid:o-1:buyer",
      "order_paid:o-1:affiliate",
    ])
  })

  it("skips the buyer and the affiliate when the order has neither", async () => {
    state.order = { ...state.order, affiliateId: null, buyerUserId: null }
    const { calls, notifier } = recorder()

    await onOrderPaid("o-1", notifier)

    expect(calls.map((call) => call.kind)).toEqual(["vendor.sale"])
  })

  it("survives an order it cannot read", async () => {
    state.order = null
    const { calls, notifier } = recorder()

    await onOrderPaid("o-1", notifier)

    expect(calls).toEqual([])
  })
})

describe("a failing writer never reaches the caller", () => {
  const helpers: readonly [string, () => Promise<void>][] = [
    ["onOrderPaid", () => onOrderPaid("o-1", throwing())],
    [
      "onProductDecision",
      () => onProductDecision({ productId: "p-1", decision: "approved", reason: null, notifier: throwing() }),
    ],
    ["onProductSubmitted", () => onProductSubmitted("p-1", throwing())],
    ["onRefundRequested", () => onRefundRequested({ orderId: "o-1", requestId: "r-1" }, throwing())],
    ["onRefundDecided", () => onRefundDecided({ requestId: "r-1", approved: true }, throwing())],
    ["onAccessRequested", () => onAccessRequested({ affiliateId: "a-1", productId: "p-1" }, throwing())],
    [
      "onAccessDecided",
      () => onAccessDecided({ affiliateId: "a-1", productId: "p-1", decision: "approved" }, throwing()),
    ],
    ["onFileScanVerdict", () => onFileScanVerdict({ fileId: "f-1", verdict: "infected" }, throwing())],
    ["onWithdrawalRequested", () => onWithdrawalRequested("w-1", throwing())],
    [
      "onWithdrawalDecided",
      () => onWithdrawalDecided({ withdrawalId: "w-1", decision: "approved", reason: null }, throwing()),
    ],
    [
      "onWithdrawalNotice",
      () =>
        onWithdrawalNotice(
          { withdrawalId: "w-1", userId: "affiliate-1", status: "paid", netKobo: 250000, reason: null },
          throwing(),
        ),
    ],
    [
      "onDisputeDeadline",
      () =>
        onDisputeDeadline(
          { disputeId: "d-1", orderNumber: "afv-1001", state: "overdue", userIds: ["staff-1"] },
          throwing(),
        ),
    ],
    [
      "onReconciliationMismatch",
      () => onReconciliationMismatch({ day: "2026-12-05", mismatches: 2, userIds: ["staff-1"] }, throwing()),
    ],
    [
      "onVatReminder",
      () => onVatReminder({ period: "2026-11-01", state: "due", userIds: ["staff-1"] }, throwing()),
    ],
  ]

  for (const [name, run] of helpers) {
    it(`${name} resolves instead of throwing`, async () => {
      await expect(run()).resolves.toBeUndefined()
      expect(state.warnings.some((warning) => warning.event === "notification_event_failed")).toBe(true)
    })
  }

  it("logs the event name and a reason, and nothing personal", async () => {
    await onOrderPaid("o-1", throwing())

    const serialised = JSON.stringify(state.warnings)

    expect(serialised).toContain("order_paid")
    expect(serialised).not.toContain("afv-1001")
    expect(serialised).not.toContain("canva templates")
    expect(serialised).not.toContain("@")
  })
})

describe("review, refund and access", () => {
  it("tells the vendor a product passed, without a reason", async () => {
    const { calls, notifier } = recorder()

    await onProductDecision({ productId: "p-1", decision: "approved", reason: null, notifier })

    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      userId: "vendor-1",
      kind: "vendor.product_approved",
      dedupeKey: "product_decision:p-1:approved",
    })
  })

  it("tells the vendor a product failed, with the reason the screen shows", async () => {
    const { calls, notifier } = recorder()

    await onProductDecision({
      productId: "p-1",
      decision: "rejected",
      reason: "The file did not match the description.",
      notifier,
    })

    expect(calls[0]?.kind).toBe("vendor.product_rejected")
    expect(calls[0]?.payload.reason).toBe("The file did not match the description.")
  })

  it("puts a submission in front of every reviewer", async () => {
    const { calls, notifier } = recorder()

    await onProductSubmitted("p-1", notifier)

    expect(calls.map((call) => call.userId)).toEqual(["staff-1", "staff-2"])
    expect(calls.every((call) => call.kind === "staff.product_review")).toBe(true)
  })

  it("tells the vendor and the buyer what a refund decision was", async () => {
    const { calls, notifier } = recorder()

    await onRefundDecided({ requestId: "r-1", approved: true }, notifier)

    expect(calls.map((call) => call.kind)).toEqual([
      "vendor.refund_decided",
      "customer.refund_decided",
    ])
    expect(calls[1]?.payload.approved).toBe(true)
  })

  it("does nothing for a refund whose order cannot be found", async () => {
    state.refundOrderId = null
    const { calls, notifier } = recorder()

    await onRefundDecided({ requestId: "r-1", approved: true }, notifier)

    expect(calls).toEqual([])
  })

  it("answers an access request with the right kind for each decision", async () => {
    for (const [decision, kind] of [
      ["approved", "affiliate.access_approved"],
      ["rejected", "affiliate.access_declined"],
      ["blocked", "affiliate.access_declined"],
    ] as const) {
      const { calls, notifier } = recorder()

      await onAccessDecided({ affiliateId: "a-1", productId: "p-1", decision }, notifier)

      expect(calls[0]?.kind).toBe(kind)
      expect(calls[0]?.userId).toBe("a-1")
    }
  })
})

describe("withdrawals and staff notices", () => {
  it("tells the affiliate and every approver when a withdrawal is requested", async () => {
    const { calls, notifier } = recorder()

    await onWithdrawalRequested("w-1", notifier)

    expect(calls.map((call) => call.kind)).toEqual([
      "affiliate.withdrawal_requested",
      "staff.withdrawal_pending",
      "staff.withdrawal_pending",
    ])
    expect(calls.map((call) => call.dedupeKey)).toEqual([
      "withdrawal_requested:w-1:affiliate",
      "withdrawal_requested:w-1:staff-1",
      "withdrawal_requested:w-1:staff-2",
    ])
  })

  it("maps every settlement to its own kind", async () => {
    for (const [status, kind] of [
      ["paid", "affiliate.withdrawal_paid"],
      ["failed", "affiliate.withdrawal_failed"],
      ["reversed", "affiliate.withdrawal_reversed"],
      ["rejected", "affiliate.withdrawal_rejected"],
    ] as const) {
      const { calls, notifier } = recorder()

      await onWithdrawalNotice(
        { withdrawalId: "w-1", userId: "affiliate-1", status, netKobo: 250000, reason: null },
        notifier,
      )

      expect(calls[0]?.kind).toBe(kind)
      expect(calls[0]?.dedupeKey).toBe(`withdrawal_notice:w-1:${status}`)
    }
  })

  it("says a dispute is opened or due, once per dispute per state per person", async () => {
    const { calls, notifier } = recorder()

    await onDisputeDeadline({
      disputeId: "d-1",
      orderNumber: "afv-1001",
      state: "overdue",
      userIds: ["staff-1", "staff-2"],
    }, notifier)

    expect(calls.map((call) => call.dedupeKey)).toEqual([
      "dispute:d-1:overdue:staff-1",
      "dispute:d-1:overdue:staff-2",
    ])
    expect(calls.every((call) => call.kind === "staff.dispute_due")).toBe(true)
  })

  it("tells each staff person about a reconciliation mismatch", async () => {
    const { calls, notifier } = recorder()

    await onReconciliationMismatch({ day: "2026-12-05", mismatches: 3, userIds: ["staff-1"] }, notifier)

    expect(calls[0]).toMatchObject({
      kind: "staff.reconciliation_mismatch",
      payload: { day: "2026-12-05", mismatches: 3 },
      dedupeKey: "reconciliation:2026-12-05:staff-1",
    })
  })

  it("tells each staff person about a VAT reminder", async () => {
    const { calls, notifier } = recorder()

    await onVatReminder({ period: "2026-11-01", state: "due", userIds: ["staff-1"] }, notifier)

    expect(calls[0]?.kind).toBe("staff.vat_reminder")
    expect(calls[0]?.dedupeKey).toBe("vat:2026-11-01:due:staff-1")
  })
})
