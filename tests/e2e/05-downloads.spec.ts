import { expect, test } from "./support/fixtures"
import { fireWebhook } from "./support/flows"
import {
  claimDownload,
  createOrder,
  downloadCount,
  downloadLogCount,
  entitlementCount,
  entitlementRevocation,
  entitlementsForOrder,
  requireOrder,
  uniqueSuffix,
} from "./support/supabase"

// Go/no-go item: a paid buyer can download, within the limit, and a refunded
// order or a different signed-in person cannot.
//
// Two layers, because the file itself needs a storage account this suite does not
// have:
//
//   * the pages, driven in a browser, prove who may see a purchase at all;
//   * claim_download — the function the app calls when the download button is
//     pressed — proves the counter, the limit and the revocation. Only the five
//     minute signed URL after it is skipped, and that is a signing call, not a
//     decision.

test("the download counter, the limit, the refund and the wrong person", async ({
  admin,
  paystack,
  world,
  page,
  makeUser,
  signIn,
  selectApp,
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

  const [entitlementId] = await entitlementsForOrder(admin, order.orderId)

  if (entitlementId === undefined) {
    throw new Error("a paid order produced no entitlement")
  }

  // A different signed-in person is refused, by the page and by the function.
  const stranger = await makeUser("customer", "Download Stranger")
  await signIn(stranger)
  await selectApp("account")
  await page.goto(`/purchases/${order.orderId}`)

  // The read model answers 'forbidden' for a real order that is not theirs, and
  // the page shows the sentence rather than any of the order's data.
  await expect(page.getByText(/you do not have access to that/i)).toBeVisible()
  await expect(page.getByText(order.number)).toHaveCount(0)

  expect(await claimDownload(admin, { entitlementId, buyerUserId: stranger.id })).toEqual({
    ok: false,
    code: "forbidden",
  })
  expect(await downloadCount(admin, entitlementId)).toBe(0)

  // The buyer sees the purchase and its order number.
  await signIn(world.buyer)
  await selectApp("account")
  await page.goto(`/purchases/${order.orderId}`)
  await expect(page.getByText(order.number)).toBeVisible()

  // Three claims are counted; the fourth is refused by the limit, not by luck.
  const maxDownloads = 3

  for (let attempt = 1; attempt <= maxDownloads; attempt += 1) {
    expect(
      await claimDownload(admin, { entitlementId, buyerUserId: world.buyer.id }),
      `claim ${attempt} of ${maxDownloads}`,
    ).toEqual({ ok: true, code: null })
  }

  expect(await downloadCount(admin, entitlementId)).toBe(maxDownloads)
  expect(await downloadLogCount(admin, entitlementId)).toBe(maxDownloads)

  expect(await claimDownload(admin, { entitlementId, buyerUserId: world.buyer.id })).toEqual({
    ok: false,
    code: "download_limit",
  })
  // A refused claim does not count.
  expect(await downloadCount(admin, entitlementId)).toBe(maxDownloads)

  // A refund revokes the entitlement, and the record of it stays.
  await fireWebhook(paystack, "refund.processed", {
    id: 95002,
    reference,
    amount: order.totalKobo,
    currency: "NGN",
    status: "processed",
    transaction: { reference },
  })

  expect((await requireOrder(admin, reference)).status).toBe("refunded")
  expect(await entitlementCount(admin, order.orderId)).toBe(0)

  const revocation = await entitlementRevocation(admin, entitlementId)
  expect(revocation.revokedAt).not.toBeNull()
  expect(revocation.reason).toBe("refund")

  expect(await claimDownload(admin, { entitlementId, buyerUserId: world.buyer.id })).toEqual({
    ok: false,
    code: "revoked",
  })

  // And the buyer's own page says so, and offers no button.
  await page.goto(`/purchases/${order.orderId}`)
  await expect(page.getByText(order.number)).toBeVisible()
  await expect(page.getByText(/withdrawn from this order/i)).toBeVisible()
  await expect(page.getByRole("button", { name: /^download$/i })).toHaveCount(0)
})
