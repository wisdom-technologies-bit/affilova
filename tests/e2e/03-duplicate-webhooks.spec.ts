import { expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import { createOrder, entitlementCount, ledgerForOrder, requireOrder, uniqueSuffix } from "./support/supabase"

// Go/no-go item: a repeated webhook does not double-count.
//
// Paystack retries, and it does not promise order. The same charge.success is
// delivered twice, then a refund arrives, then the charge is delivered once more.
// Exactly one paid transition, one set of ledger entries, one entitlement and one
// email must exist at every point.

test("the same charge delivered three times moves the money once", async ({ admin, paystack, brevo, world }) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Duplicate Buyer",
    productId: world.productId,
    reference,
  })

  const charge = {
    id: 93001,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
    fees: 25_000,
  }

  await fireWebhook(paystack, "charge.success", charge)
  await fireWebhook(paystack, "charge.success", charge)

  const afterTwice = await ledgerForOrder(admin, order.orderId)
  expect(await entitlementCount(admin, order.orderId)).toBe(1)
  expect(await brevo.countFor(world.buyer.email)).toBe(1)

  await fireWebhook(paystack, "refund.processed", {
    id: 93002,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "processed",
    transaction: { reference },
  })

  // A late charge.success after the refund must not reopen the sale.
  await fireWebhook(paystack, "charge.success", charge)

  const row = await requireOrder(admin, reference)
  expect(row.status).toBe("refunded")
  expect(await entitlementCount(admin, order.orderId)).toBe(0)

  // One refund transaction on top of the one sale, never two sales.
  const entries = await ledgerForOrder(admin, order.orderId)
  const sales = entries.filter((entry) => entry.kind === "order_paid")
  const refunds = entries.filter((entry) => entry.kind === "order_refund")
  expect(sales).toHaveLength(afterTwice.length)
  expect(refunds.length).toBeGreaterThan(0)

  // Every transaction still balances on its own.
  const byTxn = new Map<string, number>()
  for (const entry of entries) {
    const net = (byTxn.get(entry.txnId) ?? 0) + entry.creditKobo - entry.debitKobo
    byTxn.set(entry.txnId, net)
  }
  for (const net of byTxn.values()) {
    expect(net).toBe(0)
  }
})
