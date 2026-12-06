import "server-only"

import { logger } from "@/lib/logger"

import type { NotificationKind, NotificationPayloads } from "./catalog"
import {
  readOrderFacts,
  readProductFacts,
  readProductFileFacts,
  readRefundRequestOrderId,
  readRoleUserIds,
  readWithdrawalFacts,
} from "./facts"
import { notify, notifyMany } from "./write"

// One function per thing that happens, called from the place it already happens.
//
// Every function here is best effort and returns nothing a caller can act on: it
// runs after the primary operation has committed, it catches everything, and a
// failure is a log line and a missing row. That is the contract the brief asks
// for, and it is enforced in one place (lib/notifications/write.ts) rather than
// repeated in fifteen call sites.
//
// The dedupe keys are here, not at the call sites, so "one notification per event
// per person" is a property of the event's name and not of whoever remembered to
// pass a key. A webhook delivered twice, a job retried, a double click: the same
// key, and the database writes one row.

async function safe(event: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (error) {
    logger.warn("notification_event_failed", {
      event,
      reason: error instanceof Error ? error.message.slice(0, 120) : "unknown",
    })
  }
}

/** The type of the writer, so a test can pass a fake one. */
export type Notifier = <K extends NotificationKind>(input: {
  userId: string
  kind: K
  payload: NotificationPayloads[K]
  dedupeKey?: string | null
}) => Promise<boolean>

/** One order paid: the vendor sold, the buyer has a receipt, the affiliate earned. */
export async function onOrderPaid(orderId: string, notifier: Notifier = notify): Promise<void> {
  await safe("order_paid", async () => {
    const order = await readOrderFacts(orderId)

    if (order === null) {
      return
    }

    await notifier({
      userId: order.vendorId,
      kind: "vendor.sale",
      payload: {
        orderNumber: order.orderNumber,
        productTitle: order.productTitle,
        amountKobo: order.totalKobo,
      },
      dedupeKey: `order_paid:${order.orderId}:vendor`,
    })

    if (order.buyerUserId !== null) {
      await notifier({
        userId: order.buyerUserId,
        kind: "customer.receipt_ready",
        payload: {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          productTitle: order.productTitle,
        },
        dedupeKey: `order_paid:${order.orderId}:buyer`,
      })
    }

    if (order.affiliateId !== null) {
      await notifier({
        userId: order.affiliateId,
        kind: "affiliate.commission_pending",
        payload: {
          orderNumber: order.orderNumber,
          productTitle: order.productTitle,
          amountKobo: order.totalKobo,
        },
        dedupeKey: `order_paid:${order.orderId}:affiliate`,
      })
    }
  })
}

/** A product passed or failed review, with the reason the screen already shows. */
export async function onProductDecision(input: {
  productId: string
  decision: "approved" | "rejected"
  reason: string | null
  notifier?: Notifier
}): Promise<void> {
  const notifier = input.notifier ?? notify

  await safe("product_decision", async () => {
    const product = await readProductFacts(input.productId)

    if (product === null) {
      return
    }

    if (input.decision === "approved") {
      await notifier({
        userId: product.vendorId,
        kind: "vendor.product_approved",
        payload: { productId: product.productId, productTitle: product.title },
        dedupeKey: `product_decision:${product.productId}:approved`,
      })

      return
    }

    await notifier({
      userId: product.vendorId,
      kind: "vendor.product_rejected",
      payload: {
        productId: product.productId,
        productTitle: product.title,
        reason: input.reason ?? "The review did not pass.",
      },
      dedupeKey: `product_decision:${product.productId}:rejected`,
    })
  })
}

/** A vendor submitted a product, so the review queue has something in it. */
export async function onProductSubmitted(productId: string, notifier?: Notifier): Promise<void> {
  const write = notifier ?? notify

  await safe("product_submitted", async () => {
    const product = await readProductFacts(productId)

    if (product === null) {
      return
    }

    const staff = await readRoleUserIds(["admin", "moderator"])

    if (staff.length === 0) {
      return
    }

    for (const userId of staff) {
      await write({
        userId,
        kind: "staff.product_review",
        payload: { productId: product.productId, productTitle: product.title },
        dedupeKey: `product_review:${product.productId}:${userId}`,
      })
    }
  })
}

/** A buyer asked for their money back. The vendor needs to know. */
export async function onRefundRequested(
  input: { orderId: string; requestId: string },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("refund_requested", async () => {
    const order = await readOrderFacts(input.orderId)

    if (order === null) {
      return
    }

    await notifier({
      userId: order.vendorId,
      kind: "vendor.refund_requested",
      payload: {
        orderNumber: order.orderNumber,
        productTitle: order.productTitle,
        amountKobo: order.totalKobo,
      },
      dedupeKey: `refund_requested:${input.requestId}:vendor`,
    })
  })
}

/** A refund was approved or declined: the vendor and the buyer both hear it. */
export async function onRefundDecided(
  input: { requestId: string; approved: boolean },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("refund_decided", async () => {
    const orderId = await readRefundRequestOrderId(input.requestId)

    if (orderId === null) {
      return
    }

    const order = await readOrderFacts(orderId)

    if (order === null) {
      return
    }

    await notifier({
      userId: order.vendorId,
      kind: "vendor.refund_decided",
      payload: {
        orderNumber: order.orderNumber,
        amountKobo: order.totalKobo,
        approved: input.approved,
      },
      dedupeKey: `refund_decided:${input.requestId}:vendor`,
    })

    if (order.buyerUserId !== null) {
      await notifier({
        userId: order.buyerUserId,
        kind: "customer.refund_decided",
        payload: {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          approved: input.approved,
          amountKobo: order.totalKobo,
        },
        dedupeKey: `refund_decided:${input.requestId}:buyer`,
      })
    }
  })
}

/** An affiliate asked to promote an approval-only product. */
export async function onAccessRequested(
  input: { affiliateId: string; productId: string },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("access_requested", async () => {
    const product = await readProductFacts(input.productId)

    if (product === null) {
      return
    }

    await notifier({
      userId: product.vendorId,
      kind: "vendor.affiliate_access_requested",
      payload: { productTitle: product.title },
      dedupeKey: `access_requested:${input.productId}:${input.affiliateId}`,
    })
  })
}

/** A vendor answered an affiliate's request. */
export async function onAccessDecided(
  input: { affiliateId: string; productId: string; decision: "approved" | "rejected" | "blocked" },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("access_decided", async () => {
    const product = await readProductFacts(input.productId)

    if (product === null) {
      return
    }

    await notifier({
      userId: input.affiliateId,
      kind: input.decision === "approved" ? "affiliate.access_approved" : "affiliate.access_declined",
      payload: { productTitle: product.title },
      dedupeKey: `access_decided:${input.productId}:${input.affiliateId}:${input.decision}`,
    })
  })
}

/** A product file's scan did not come back clean. */
export async function onFileScanVerdict(
  input: {
    fileId: string
    verdict: "infected" | "rejected" | "needs_review" | "error"
  },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("file_scan", async () => {
    const file = await readProductFileFacts(input.fileId)

    if (file === null) {
      return
    }

    await notifier({
      userId: file.vendorId,
      kind: "vendor.file_scan_failed",
      payload: {
        productId: file.productId,
        productTitle: file.productTitle,
        verdict: input.verdict,
      },
      dedupeKey: `file_scan:${input.fileId}:${input.verdict}`,
    })
  })
}

/** A withdrawal was requested: the person who asked, and the people who approve. */
export async function onWithdrawalRequested(
  withdrawalId: string,
  notifier: Notifier = notify,
): Promise<void> {
  await safe("withdrawal_requested", async () => {
    const withdrawal = await readWithdrawalFacts({ withdrawalId })

    if (withdrawal === null) {
      return
    }

    await notifier({
      userId: withdrawal.userId,
      kind: "affiliate.withdrawal_requested",
      payload: { amountKobo: withdrawal.netKobo },
      dedupeKey: `withdrawal_requested:${withdrawal.withdrawalId}:affiliate`,
    })

    const staff = await readRoleUserIds(["admin", "finance"])

    for (const userId of staff) {
      await notifier({
        userId,
        kind: "staff.withdrawal_pending",
        payload: { reference: withdrawal.reference, amountKobo: withdrawal.netKobo },
        dedupeKey: `withdrawal_requested:${withdrawal.withdrawalId}:${userId}`,
      })
    }
  })
}

/** A withdrawal was approved or rejected by a person. */
export async function onWithdrawalDecided(
  input: { withdrawalId: string; decision: "approved" | "rejected"; reason: string | null },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("withdrawal_decided", async () => {
    const withdrawal = await readWithdrawalFacts({ withdrawalId: input.withdrawalId })

    if (withdrawal === null) {
      return
    }

    if (input.decision === "approved") {
      await notifier({
        userId: withdrawal.userId,
        kind: "affiliate.withdrawal_approved",
        payload: { amountKobo: withdrawal.netKobo },
        dedupeKey: `withdrawal_decided:${withdrawal.withdrawalId}:approved`,
      })

      return
    }

    await notifier({
      userId: withdrawal.userId,
      kind: "affiliate.withdrawal_rejected",
      payload: { amountKobo: withdrawal.netKobo, reason: input.reason },
      dedupeKey: `withdrawal_decided:${withdrawal.withdrawalId}:rejected`,
    })
  })
}

/**
 * A withdrawal settled: paid, failed, reversed or rejected.
 *
 * Called from the notice job, which already knows the amounts, so this takes the
 * facts rather than reading them again.
 */
export async function onWithdrawalNotice(
  input: {
    withdrawalId: string
    userId: string
    status: "paid" | "failed" | "reversed" | "rejected"
    netKobo: number
    reason: string | null
  },
  notifier: Notifier = notify,
): Promise<void> {
  const kinds = {
    paid: "affiliate.withdrawal_paid",
    failed: "affiliate.withdrawal_failed",
    reversed: "affiliate.withdrawal_reversed",
    rejected: "affiliate.withdrawal_rejected",
  } as const

  await safe("withdrawal_notice", async () => {
    if (input.status === "rejected") {
      await notifier({
        userId: input.userId,
        kind: kinds.rejected,
        payload: { amountKobo: input.netKobo, reason: input.reason },
        dedupeKey: `withdrawal_notice:${input.withdrawalId}:rejected`,
      })

      return
    }

    await notifier({
      userId: input.userId,
      kind: kinds[input.status],
      payload: { amountKobo: input.netKobo },
      dedupeKey: `withdrawal_notice:${input.withdrawalId}:${input.status}`,
    })
  })
}

/** A dispute's deadline state, once per dispute per state, for each staff person. */
export async function onDisputeDeadline(
  input: {
    disputeId: string
    orderNumber: string
    state: "open" | "due_soon" | "overdue"
    userIds: readonly string[]
  },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("dispute_deadline", async () => {
    for (const userId of input.userIds) {
      await notifier({
        userId,
        kind: input.state === "open" ? "staff.dispute_opened" : "staff.dispute_due",
        payload: { disputeId: input.disputeId, orderNumber: input.orderNumber, state: input.state },
        dedupeKey: `dispute:${input.disputeId}:${input.state}:${userId}`,
      })
    }
  })
}

/** The daily reconciliation did not agree. */
export async function onReconciliationMismatch(
  input: { day: string; mismatches: number; userIds: readonly string[] },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("reconciliation", async () => {
    for (const userId of input.userIds) {
      await notifier({
        userId,
        kind: "staff.reconciliation_mismatch",
        payload: { day: input.day, mismatches: input.mismatches },
        dedupeKey: `reconciliation:${input.day}:${userId}`,
      })
    }
  })
}

/** A VAT period is due or overdue. */
export async function onVatReminder(
  input: { period: string; state: "due" | "overdue"; userIds: readonly string[] },
  notifier: Notifier = notify,
): Promise<void> {
  await safe("vat_reminder", async () => {
    for (const userId of input.userIds) {
      await notifier({
        userId,
        kind: "staff.vat_reminder",
        payload: { period: input.period, state: input.state },
        dedupeKey: `vat:${input.period}:${input.state}:${userId}`,
      })
    }
  })
}

/**
 * The same notification to several people at once.
 *
 * Kept for the callers that already have the ids and the payload and do not need
 * one of the named events above.
 */
export async function notifyStaff<K extends NotificationKind>(
  input: { userIds: readonly string[]; kind: K; payload: NotificationPayloads[K]; key: string },
): Promise<number> {
  return notifyMany({
    userIds: input.userIds,
    kind: input.kind,
    payload: input.payload,
    dedupeKey: (userId) => `${input.key}:${userId}`,
  })
}
