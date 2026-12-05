import { expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import {
  availableKobo,
  createOrder,
  entitlementCount,
  ledgerForOrder,
  requireOrder,
  uniqueSuffix,
} from "./support/supabase"

// Go/no-go item: a refund reverses the ledger, claws back the commission and
// revokes the download.

test("a refund reverses every account and revokes access", async ({ admin, paystack, brevo, world }) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Refund Buyer",
    productId: world.productId,
    affiliateUserId: world.affiliate.id,
    reference,
  })

  await fireWebhook(paystack, "charge.success", {
    id: 96001,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
  })

  const before = await ledgerForOrder(admin, order.orderId)
  expect(await entitlementCount(admin, order.orderId)).toBe(1)

  await fireWebhook(paystack, "refund.processed", {
    id: 96002,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "processed",
    transaction: { reference },
  })

  expect((await requireOrder(admin, reference)).status).toBe("refunded")
  expect(await entitlementCount(admin, order.orderId)).toBe(0)

  const after = await ledgerForOrder(admin, order.orderId)
  expect(after.length).toBeGreaterThan(before.length)
  expect(after.some((entry) => entry.kind === "order_refund")).toBe(true)

  // The affiliate's commission is clawed back, so nothing is withdrawable.
  expect(await availableKobo(admin, world.affiliate.id)).toBe(0)

  // A notice went out, and the whole ledger still sums to zero.
  expect(await brevo.countFor(world.buyer.email)).toBeGreaterThanOrEqual(1)

  const total = after.reduce((sum, entry) => sum + entry.creditKobo - entry.debitKobo, 0)
  expect(total).toBe(0)
})
