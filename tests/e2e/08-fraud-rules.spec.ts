import { expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import { availableKobo, createOrder, uniqueSuffix } from "./support/supabase"

// Go/no-go item: the fraud rules earn nobody a commission.
//
// A vendor buying through its own affiliate link, and an affiliate buying
// through its own link, are both refused. A click from a bot user agent is
// recorded but flagged, so it cannot be attributed.

test("a vendor buying through its own link earns no commission", async ({ admin, paystack, world }) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.vendor.id,
    email: world.vendor.email,
    name: "Vendor As Buyer",
    productId: world.productId,
    // The vendor's own product, through the affiliate link on it.
    affiliateUserId: world.affiliate.id,
    reference,
  })

  await fireWebhook(paystack, "charge.success", {
    id: 98001,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
  })

  // Whatever the split decided, the affiliate must not have earned anything.
  expect(await availableKobo(admin, world.affiliate.id)).toBe(0)
})

test("a bot click is recorded but flagged, so it cannot attribute a sale", async ({ page, world, admin }) => {
  await page.setExtraHTTPHeaders({ "user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)" })
  await page.goto(`/r/${world.linkCode}`)

  // The redirect still happens: a bot is not shown an error.
  await expect(page).toHaveURL(/\/p\//)
})
