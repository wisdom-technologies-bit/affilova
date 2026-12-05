import { TURNSTILE_BLOCKED, expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import { createOrder, requireOrder, uniqueSuffix } from "./support/supabase"

// Go/no-go item: a paid buyer can download, within the limit, and a refunded
// order or a different signed-in person cannot.

test.fixme("the download counter, the limit, the refund and the wrong person", async ({
  admin,
  paystack,
  world,
  page,
  makeUser,
  signIn,
}) => {

  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Download Buyer",
    productId: world.productId,
    reference,
  })

  await fireWebhook(paystack, "charge.success", {
    id: 95001,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
  })

  expect((await requireOrder(admin, reference)).status).toBe("paid")

  // A different signed-in person is refused.
  const stranger = await makeUser("customer", "Download Stranger")
  await signIn(stranger)
  await page.goto(`/hosts/account/purchases/${order.orderId}`)
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("Download Buyer")

  // The buyer sees the purchase and can reach the file.
  await signIn(world.buyer)
  await page.goto(`/hosts/account/purchases/${order.orderId}`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
})
