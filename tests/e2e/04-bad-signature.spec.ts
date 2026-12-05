import { createHmac } from "node:crypto"

import { expect, test } from "./support/fixtures"
import { createOrder, entitlementCount, ledgerForOrder, requireOrder, uniqueSuffix } from "./support/supabase"

// Go/no-go item: nothing that is not Paystack can move an order.
//
// Three attacks: a body that was tampered with after signing, a signature made
// with the wrong key, and a real payment whose amount does not match the order.

test("a tampered body and a wrong signature change nothing", async ({ admin, env, world, request }) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Tamper Buyer",
    productId: world.productId,
    reference,
  })

  const appUrl = env.E2E_APP_URL
  const webhookUrl = `${appUrl}/api/paystack/webhook`
  const secret = env.PAYSTACK_SECRET_KEY

  const honest = JSON.stringify({
    event: "charge.success",
    data: {
      id: 94001,
      reference,
      amount: order.totalKobo,
      currency: "NGN",
      status: "success",
      paid_at: new Date().toISOString(),
      channel: "card",
    },
  })

  const goodSignature = createHmac("sha512", secret).update(honest).digest("hex")
  const tampered = honest.replace(`"amount":${order.totalKobo}`, `"amount":${order.totalKobo * 100}`)

  // 1. The bytes changed after the signature was made.
  const tamperedResponse = await request.post(webhookUrl, {
    headers: { "x-paystack-signature": goodSignature, "content-type": "application/json" },
    data: tampered,
  })
  expect(tamperedResponse.status()).toBe(401)
  expect(await tamperedResponse.text()).toBe("")

  // 2. A signature made with the wrong key.
  const wrongKey = createHmac("sha512", "sk_test_not_the_real_one").update(honest).digest("hex")
  const wrongResponse = await request.post(webhookUrl, {
    headers: { "x-paystack-signature": wrongKey, "content-type": "application/json" },
    data: honest,
  })
  expect(wrongResponse.status()).toBe(401)

  // 3. Nothing moved.
  expect((await requireOrder(admin, reference)).status).toBe("pending")
  expect(await ledgerForOrder(admin, order.orderId)).toHaveLength(0)
  expect(await entitlementCount(admin, order.orderId)).toBe(0)
})

test("a payment for the wrong amount leaves the order unfulfilled", async ({ admin, paystack, world }) => {
  const reference = `AFF-E2E-${uniqueSuffix()}`

  const order = await createOrder(admin, {
    buyerUserId: world.buyer.id,
    email: world.buyer.email,
    name: "Mismatch Buyer",
    productId: world.productId,
    reference,
  })

  // The customer is charged one kobo less than the order asks for.
  await paystack.setVerifyAmount(reference, order.totalKobo - 1)

  await paystack.fire("charge.success", {
    id: 94002,
    reference,
    amount: order.totalKobo - 1,
    currency: "NGN",
    status: "success",
    paid_at: new Date().toISOString(),
    channel: "card",
  })

  const row = await requireOrder(admin, reference)
  expect(row.status).not.toBe("paid")
  expect(await ledgerForOrder(admin, order.orderId)).toHaveLength(0)
  expect(await entitlementCount(admin, order.orderId)).toBe(0)
})
