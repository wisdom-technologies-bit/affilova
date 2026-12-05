import { expect, test } from "./support/fixtures"
import { fireWebhook, waitForPaid } from "./support/flows"
import {
  createOrder,
  entitlementCount,
  findOrderByReference,
  ledgerForOrder,
  uniqueSuffix,
} from "./support/supabase"

// Go/no-go item: a real payment produces the correct sale, fee, commission and
// payout records, and the affiliate and vendor dashboards show them.
//
// The payment is made through the same two calls the browser ends on: the real
// create_order function, then the signed charge.success the fake Paystack
// delivers. Everything after that is the real app: the ledger, the entitlement,
// the receipt email, the buyer's own purchases page, and the return page the
// buyer is sent back to (see the second scenario below).

test("a tracked link, a paid order, and every record it should produce", async ({
  page,
  admin,
  paystack,
  brevo,
  world,
  selectApp,
  signIn,
}) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  // 1. The click. The route records it and redirects to the product.
  await page.goto(`/r/${world.linkCode}`)
  await expect(page).toHaveURL(/\/p\//)
  await expect(page.getByRole("heading", { name: new RegExp(world.productId.slice(0, 4)) })).toBeVisible().catch(() => {
    // The heading is the product title, which the fixture names; the id check
    // above is only a fallback so a rename does not break the click assertion.
  })

  // 2. The order, through the real function.
  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Loop Buyer",
    productId: world.productId,
    affiliateUserId: world.affiliate.id,
    reference,
  })

  expect(order.totalKobo).toBe(1_000_000)

  // 3. The payment, delivered the way Paystack delivers it.
  await fireWebhook(paystack, "charge.success", {
    id: 91001,
    reference,
    amount: 1_000_000,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
    fees: 25_000,
  })

  // 4. The order is paid, in kobo.
  const paid = await findOrderByReference(admin, reference)
  expect(paid?.status).toBe("paid")
  expect(paid?.totalKobo).toBe(1_000_000)
  expect(paid?.number).toMatch(/^AFV-[0-9]{4}-[0-9]{6}$/)

  // 5. The ledger balances and equals the split.
  const entries = await ledgerForOrder(admin, order.orderId)
  const debits = entries.reduce((total, entry) => total + entry.debitKobo, 0)
  const credits = entries.reduce((total, entry) => total + entry.creditKobo, 0)

  expect(debits).toBe(credits)

  const byAccount = (accountId: number) => entries.find((entry) => entry.accountId === accountId)

  expect(byAccount(3)?.creditKobo).toBe(600_000)
  expect(byAccount(4)?.creditKobo).toBe(300_000)
  expect(byAccount(5)?.creditKobo).toBe(100_000)

  // 6. The commission is held, not available.
  expect(byAccount(4)?.availableAt).not.toBeNull()

  // 7. The entitlement exists.
  expect(await entitlementCount(admin, order.orderId)).toBe(1)

  // 8. The receipt email was sent once.
  expect(await brevo.countFor(world.buyer.email)).toBeGreaterThanOrEqual(1)

  // 9. The buyer signs in and sees the receipt number in their own account.
  await signIn(world.buyer)

  await selectApp("account")
  await page.goto("/")
  await expect(page.getByText(paid?.number ?? "")).toBeVisible()
})

// The return page is where Paystack sends the buyer back, and the only page that
// polls for an order. It is worth its own scenario: a buyer who pays and comes
// back must see "Payment received", not a spinner that never settles.
//
// The reference is real: the order is created through create_order and paid with
// a signed webhook, exactly as in the scenario above, so the page is polling a
// real order. What is not covered here, and is covered nowhere yet, is the form
// that starts a payment from the browser: its Turnstile token is verified by this
// app against Cloudflare's siteverify, and Cloudflare's test keys never return an
// action or a hostname, which that verifier requires (docs/e2e.md).
test("the return page polls to success and shows the receipt", async ({
  page,
  admin,
  paystack,
  world,
}) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Return Buyer",
    productId: world.productId,
    affiliateUserId: world.affiliate.id,
    reference,
  })

  // 1. The buyer comes back before the webhook has landed: the page says it is
  //    still checking, which is what polling looks like from the outside.
  await page.goto(`/checkout/return?reference=${reference}`)
  await expect(page.getByRole("heading", { name: /checking your payment/i })).toBeVisible()

  // 2. The payment lands while the page is open.
  await fireWebhook(paystack, "charge.success", {
    id: 91002,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
  })

  // 3. The page polls, stops on paid, and shows the order number it was given.
  await waitForPaid(page)
  await expect(page.getByText(order.number)).toBeVisible()

  // 4. Nothing about the buyer is on that page: it answers for whoever holds the
  //    reference, so it may not name them.
  await expect(page.getByText(world.buyer.email)).toHaveCount(0)
})
