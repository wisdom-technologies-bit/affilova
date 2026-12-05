import { expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import { createOrder, entitlementCount, ledgerForOrder, requireOrder, uniqueSuffix } from "./support/supabase"

// Go/no-go item: the sale completes even when the buyer never comes back.
//
// The customer pays and closes the tab, so the return page is never visited and
// nothing in the browser can drive the order forward. The webhook is the only
// thing that can, and it must be enough.

test("a buyer who closes the tab still gets a completed order", async ({ admin, paystack, brevo, world }) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Closed Tab Buyer",
    productId: world.productId,
    reference,
  })

  // No page.goto anywhere: the return page is never visited.
  await fireWebhook(paystack, "charge.success", {
    id: 92001,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
    fees: 25_000,
  })

  const row = await requireOrder(admin, reference)
  expect(row.status).toBe("paid")
  expect(row.paidAt).not.toBeNull()
  expect(row.totalKobo).toBe(order.totalKobo)

  // The records the buyer would have seen on the return page exist anyway.
  expect(await entitlementCount(admin, order.orderId)).toBe(1)
  expect((await ledgerForOrder(admin, order.orderId)).length).toBeGreaterThan(0)
  expect(await brevo.countFor(world.buyer.email)).toBe(1)
})
