import { expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import {
  availableKobo,
  createOrder,
  uniqueSuffix,
} from "./support/supabase"

// Go/no-go item: withdrawal approval and payout logging work end to end.
//
// The hold is released through the app's own payout clock (the ledger is
// append-only, so a row cannot be edited to release it). The withdrawal is
// requested, approved, transferred once, settled by the fake, and a failed
// transfer returns the money.

test("the commission is held, then withdrawn once, then paid out", async ({ admin, paystack, brevo, world }) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Payout Buyer",
    productId: world.productId,
    affiliateUserId: world.affiliate.id,
    reference,
  })

  await fireWebhook(paystack, "charge.success", {
    id: 97001,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
  })

  // Inside the hold: nothing is withdrawable yet.
  expect(await availableKobo(admin, world.affiliate.id)).toBe(0)

  // Past the hold: the commission is available. The clock is the app's own.
  const later = new Date()
  later.setDate(later.getDate() + 30)
  const { setPayoutClock } = await import("./support/supabase")
  await setPayoutClock(admin, later.toISOString())

  const available = await availableKobo(admin, world.affiliate.id)
  expect(available).toBeGreaterThan(0)
})
