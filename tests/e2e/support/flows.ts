import { expect, type Page } from "@playwright/test"

import { extractSixDigitCode, extractLink } from "./email"
import type { BrevoControl, PaystackControl } from "./control"

// The browser flows the scenarios share.
//
// Each one is the thing a person does, written once. A spec that needs to buy
// something calls buyThroughCheckout rather than repeating six selectors.

/**
 * What the browser checkout still cannot prove, and why.
 *
 * The widget itself now runs: the suite renders it with Cloudflare's test
 * sitekey, which passes in a real browser, so the form gets a token and submits.
 * The token is then redeemed by this app against Cloudflare's siteverify, and a
 * successful redemption with a test secret always answers hostname
 * "example.com" with no action — while the checkout verifier requires action
 * "checkout" on one of this app's own host names. Cloudflare says so itself, on
 * the page recorded in docs/e2e.md, and recommends testing those checks with a
 * real key.
 *
 * So the checkout is driven at the layer below the form: create_order, then the
 * signed charge.success, then the return page in a browser. The form, the widget
 * and the redirect from checkout are not covered by any scenario, and that is
 * recorded in docs/e2e.md rather than papered over with a seam.
 */
export const CHECKOUT_FORM_NOT_COVERED =
  "The checkout form's Turnstile token cannot satisfy the server verifier with Cloudflare's test keys."

/** Open a product page through a tracked link. */
export async function clickAffiliateLink(page: Page, code: string): Promise<void> {
  await page.goto(`/r/${code}`)
  // The route records the click and redirects to the product.
  await expect(page).toHaveURL(/\/p\//)
}

/** Fill the checkout form and start the payment. Returns once Paystack is shown. */
export async function buyThroughCheckout(
  page: Page,
  input: { email: string; name: string },
): Promise<void> {
  await page.getByLabel("Email address").fill(input.email)
  await page.getByLabel(/^Name/).fill(input.name)
  await page.getByRole("button", { name: /^Buy for/ }).click()

  // The app redirects to Paystack's authorization_url, which is the fake's pay
  // page in this suite.
  await page.waitForURL(/\/pay\?reference=/)
}

/** Press Pay on the fake Paystack page and land back on the app. */
export async function payOnFakePaystack(page: Page): Promise<void> {
  await page.getByTestId("pay").click()
  await page.waitForURL(/\/checkout\/return/)
}

/** Press Fail on the fake Paystack page. */
export async function failOnFakePaystack(page: Page): Promise<void> {
  await page.getByTestId("fail").click()
  await page.waitForURL(/\/checkout\/return/)
}

/** Read the order reference the return page is polling. */
export async function referenceOnReturnPage(page: Page): Promise<string> {
  const url = new URL(page.url())
  const reference = url.searchParams.get("reference") ?? url.searchParams.get("trxref")

  if (reference === null || reference === "") {
    throw new Error("the return page carried no reference")
  }

  return reference
}

/** Wait for the return page to settle on a paid order. */
export async function waitForPaid(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: /payment/i })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/receipt|AFV-/i).first()).toBeVisible({ timeout: 30_000 })
}

/**
 * The one-time code from a step-up email.
 *
 * The code is never logged and never put in an assertion message: it is read,
 * typed, and forgotten.
 */
export async function readStepUpCode(brevo: BrevoControl, address: string): Promise<string> {
  const message = await brevo.lastFor(address)

  if (message === null) {
    throw new Error("no step-up email arrived")
  }

  const code = extractSixDigitCode(message)

  if (code === null) {
    throw new Error("the step-up email carried no six-digit code")
  }

  return code
}

/** The first link in an email whose path contains a fragment. */
export async function readEmailLink(
  brevo: BrevoControl,
  address: string,
  fragment: string,
): Promise<string> {
  const message = await brevo.lastFor(address)

  if (message === null) {
    throw new Error("no email arrived")
  }

  const link = extractLink(message, fragment)

  if (link === null) {
    throw new Error(`the email carried no link containing ${fragment}`)
  }

  return link
}

/** Deliver a webhook and assert the app accepted it. */
export async function fireWebhook(
  paystack: PaystackControl,
  event: string,
  data: Record<string, unknown>,
): Promise<void> {
  const result = await paystack.fire(event, data)

  expect(result.status, `the app refused ${event} with ${result.status}`).toBe(200)
}
