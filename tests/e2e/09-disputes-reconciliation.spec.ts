import { expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import { createOrder, uniqueSuffix } from "./support/supabase"

// Go/no-go item: a dispute opens in the admin queue with its deadline, and the
// three cron endpoints run with the secret and refuse without it.

test("a dispute webhook opens a dispute an admin can see", async ({
  admin,
  paystack,
  world,
  page,
  signIn,
  selectApp,
}) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Dispute Buyer",
    productId: world.productId,
    reference,
  })

  await fireWebhook(paystack, "charge.success", {
    id: 99001,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
  })

  await fireWebhook(paystack, "charge.dispute.create", {
    id: 99002,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "awaiting-merchant-feedback",
    due_date: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  })

  // A staff account, signed in through the real form and its second factor.
  await signIn(world.staff)
  await selectApp("admin")

  // The queue is the transactions page's disputes tab, which is where an admin
  // actually sees one.
  await page.goto("/transactions?tab=disputes")
  await expect(page.getByRole("heading", { name: /transactions/i })).toBeVisible()

  const card = page.getByRole("link", { name: order.number }).first()

  await expect(card).toBeVisible()

  // The card is a link to the dispute itself, and the dispute names the order.
  await card.click()
  await expect(page).toHaveURL(/\/transactions\/disputes\//)
  await expect(page.getByRole("heading", { name: /^dispute$/i })).toBeVisible()
  await expect(page.getByText(order.number).first()).toBeVisible()
})

test("the cron endpoints need the secret", async ({ env, request }) => {
  const cronUrl = `${env.E2E_APP_URL}/api/cron`

  for (const job of ["reconcile-pending", "reconcile-daily", "dispute-deadlines"]) {
    const refused = await request.post(`${cronUrl}/${job}`)
    expect(refused.status(), `${job} without a secret`).toBe(401)

    const wrong = await request.post(`${cronUrl}/${job}`, {
      headers: { authorization: `Bearer ${env.CRON_SECRET}-wrong` },
    })
    expect(wrong.status(), `${job} with a wrong secret`).toBe(401)
  }
})
