import { test as base, expect, type BrowserContext, type Page } from "@playwright/test"

import { brevoControl, paystackControl, type BrevoControl, type PaystackControl } from "./control"
import {
  fakeBrevoUrl,
  fakePaystackUrl,
  loadE2eEnv,
  turnstileTestKeys,
  type E2eEnv,
} from "./env"
import { currentTotp } from "./totp"
import {
  adminClient,
  assignRole,
  clearRateLimits,
  createAffiliate,
  createAffiliateLink,
  createLiveProduct,
  createPayoutAccount,
  createUser,
  createVendor,
  requireStack,
  setPayoutClock,
  setSetting,
  uniqueSuffix,
  type Admin,
  type CreatedUser,
  type Role,
} from "./supabase"

// The fixtures every scenario starts from.
//
// One test, one world: a fresh suffix, its own users, its own product, its own
// link. Nothing is shared between tests except the running app, the database and
// the two fakes, so the files are parallel-safe by construction.

/** The app a request belongs to, as the app itself names them. */
export type AppName = "public" | "affiliate" | "merchant" | "account" | "admin"

/** The cookie the middleware reads to serve one app from one address. */
export const APP_OVERRIDE_COOKIE = "affilova_app"

export interface World {
  suffix: string
  buyer: SeededUser
  vendor: SeededUser
  affiliate: SeededUser
  staff: SeededUser
  productId: string
  fileId: string
  linkCode: string
}

export interface SeededUser extends CreatedUser {
  role: Role
}

/** The roles the admin app is closed to without a second factor. */
export const STAFF_ROLES: readonly Role[] = ["support", "moderator", "finance", "admin"]

export function isStaffRole(role: Role): boolean {
  return STAFF_ROLES.includes(role)
}

export const test = base.extend<{
  env: E2eEnv
  admin: Admin
  paystack: PaystackControl
  brevo: BrevoControl
  world: World
  /** Serve one app from the single address the suite has. */
  selectApp: (app: AppName) => Promise<void>
  /** Create a user with a role, without signing in. */
  makeUser: (role: Role, name?: string) => Promise<SeededUser>
  /** Sign in through the real sign-in page, and the second factor if one is asked for. */
  signIn: (user: CreatedUser & { role?: Role }) => Promise<void>
}>({
  env: async ({}, use) => {
    await use(loadE2eEnv())
  },

  admin: async ({ env }, use) => {
    const admin = adminClient(env)

    // Fail with the reason, not with "fetch failed" nine times over: the stack
    // has to be up before a scenario can create anything in it.
    await requireStack(admin)

    // Every scenario here shares one address, so the sign-in limit would
    // otherwise be spent by the suite rather than by a person. The rate-limit
    // scenario does its own attempts without this in between.
    await clearRateLimits(admin)

    await use(admin)
  },

  paystack: async ({ env }, use) => {
    await use(paystackControl(fakePaystackUrl(env)))
  },

  brevo: async ({ env }, use) => {
    await use(brevoControl(fakeBrevoUrl(env)))
  },

  selectApp: async ({ context, env }, use) => {
    await use(async (app: AppName) => {
      await selectApp(context, env, app)
    })
  },

  makeUser: async ({ admin, env }, use) => {
    const created: string[] = []
    const suffix = uniqueSuffix()

    const make = async (role: Role, name?: string): Promise<SeededUser> => {
      const email = `${role}-${suffix}-${created.length}@example.test`
      const user = await createUser(admin, {
        email,
        password: "E2e-password-0123456789",
        name: name ?? `Test ${role}`,
      })

      created.push(user.id)

      if (role !== "customer") {
        await assignRole(admin, user.id, role)
      }

      return { ...user, role }
    }

    await use(make)

    // Best-effort cleanup: a failed delete must not fail a passing test.
    for (const id of created) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // Left behind on purpose; the next run makes its own data anyway.
      }
    }

    void env
  },

  world: async ({ admin, makeUser }, use) => {
    const suffix = uniqueSuffix()

    const buyer = await makeUser("customer", "Loop Buyer")
    const vendor = await makeUser("vendor", "Loop Vendor")
    const affiliate = await makeUser("affiliate", "Loop Affiliate")
    const staff = await makeUser("admin", "Loop Staff")

    await createVendor(admin, {
      userId: vendor.id,
      businessName: `Loop Shop ${suffix}`,
      slug: `loop-shop-${suffix}`,
      supportEmail: vendor.email,
    })

    await createAffiliate(admin, { userId: affiliate.id, username: `loop_${suffix}`.slice(0, 20) })

    const product = await createLiveProduct(admin, {
      vendorUserId: vendor.id,
      title: `Loop Product ${suffix}`,
      slug: `loop-product-${suffix}`,
      priceKobo: 1_000_000,
      commissionBps: 3000,
    })

    // The code alphabet excludes i, l, o, 0 and 1, so it always passes the check
    // constraint. Two characters from the suffix keep it unique.
    const alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
    const pick = (index: number): string => {
      const value = suffix.charCodeAt(index % suffix.length) + index

      return alphabet[value % alphabet.length] ?? "a"
    }
    const code = `${pick(0)}${pick(1)}${pick(2)}${pick(3)}${pick(4)}${pick(5)}${pick(6)}${pick(7)}`

    const link = await createAffiliateLink(admin, {
      affiliateUserId: affiliate.id,
      productId: product.productId,
      code,
    })

    await use({
      suffix,
      buyer,
      vendor,
      affiliate,
      staff,
      productId: product.productId,
      fileId: product.fileId,
      linkCode: link.code,
    })
  },

  signIn: async ({ page, context, env }, use) => {
    await use(async (user: CreatedUser & { role?: Role }) => {
      // Refused before the browser opens if the run is pointed at a real
      // Turnstile key: the widget would then never hand the form a token.
      turnstileTestKeys(env)

      await signInWithPassword(page, user)

      if (user.role !== undefined && isStaffRole(user.role)) {
        await completeSecondFactor(page, context, env)
      }
    })
  },
})

export { expect }

/**
 * Serve one app from the single address the suite has.
 *
 * The app decides which of its five front doors a request belongs to from the
 * host name. A local run has one host (127.0.0.1), so the same middleware offers
 * the preview override the app already has: a cookie naming the app. It is the
 * documented mechanism (lib/host-routing.ts), it decides nothing in production,
 * and it is what makes the real pages reachable here.
 */
export async function selectApp(
  context: BrowserContext,
  env: E2eEnv,
  app: AppName,
): Promise<void> {
  await context.addCookies([
    { name: APP_OVERRIDE_COOKIE, value: app, url: env.E2E_APP_URL, httpOnly: true, sameSite: "Lax" },
  ])
}

/**
 * Sign in through the real form, which is what a person does.
 *
 * The form is the same one production serves, so a broken sign-in is a failure
 * here rather than a surprise later. It needs a Turnstile token before it can be
 * submitted: the widget is rendered with Cloudflare's test sitekey, which passes
 * in a real browser, so the button enables exactly as it does for a person.
 */
export async function signInWithPassword(page: Page, user: CreatedUser): Promise<void> {
  await page.goto("/sign-in")
  await page.getByLabel("Email").fill(user.email)
  await page.getByLabel("Password").fill(user.password)

  const submit = page.getByRole("button", { name: /sign in/i })

  // The widget solves itself with the test sitekey and the form enables. If it
  // never does, the message says which half failed rather than timing out on a
  // disabled button.
  await expect(
    submit,
    "the sign-in button never enabled: the Turnstile widget did not produce a token",
  ).toBeEnabled({ timeout: 30_000 })

  await submit.click()
  // A signed-in visitor never stays on the sign-in page.
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 })
}

/**
 * Complete staff two-factor enrolment, when the app asks for it.
 *
 * STAFF_MFA_ENFORCE is on in the end-to-end environment so the suite proves the
 * rule production runs. A freshly created staff account has no factor, so the
 * admin app sends it to /two-factor/enroll; the setup key is on that page and the
 * code is computed here with node:crypto (tests/e2e/support/totp.ts). Nothing is
 * stored: the key is read, used, and forgotten.
 *
 * A non-staff account never reaches the admin app, so this is only called for a
 * staff role, and it is a no-op when the app does not redirect.
 */
export async function completeSecondFactor(
  page: Page,
  context: BrowserContext,
  env: E2eEnv,
): Promise<void> {
  await selectApp(context, env, "admin")
  await page.goto("/", { waitUntil: "domcontentloaded" })

  if (!/\/two-factor\/(enroll|verify)/.test(page.url())) {
    await selectApp(context, env, "public")

    return
  }

  if (/\/two-factor\/verify/.test(page.url())) {
    // An account that already holds a verified factor needs the code from its
    // authenticator, which this suite never had. Only a user created by a
    // fixture can be here, and those have no factor.
    throw new Error("a staff account was asked to verify a factor this run never enrolled")
  }

  const setupKey = page.locator("#copy-setup-key")

  await expect(setupKey).toBeVisible({ timeout: 30_000 })

  const secret = (await setupKey.inputValue()).replace(/\s+/g, "")

  await page.locator("#enroll-code").fill(currentTotp(secret))
  await page.getByRole("button", { name: /turn on two-factor/i }).click()

  // Either the form redirects to the page that was asked for, or it says why it
  // could not. Waiting for both makes the failure the app's own sentence rather
  // than a timeout on a redirect that never came.
  const outcome = await Promise.race([
    page
      .waitForURL((url) => !/\/two-factor\//.test(url.toString()), { timeout: 30_000 })
      .then(() => "redirected" as const),
    page
      .locator("[role='alert']")
      .first()
      .waitFor({ state: "visible", timeout: 30_000 })
      .then(() => "refused" as const),
  ]).catch(() => "timed out" as const)

  if (outcome !== "redirected") {
    const message = await page
      .locator("[role='alert']")
      .first()
      .innerText()
      .catch(() => "the page said nothing")

    throw new Error(
      `staff two-factor enrolment did not complete (${outcome}): ${message.trim()}. ` +
        "The local Supabase stack has to have TOTP enrolment enabled, which is its default.",
    )
  }

  await selectApp(context, env, "public")
}

/** A payout account old enough to withdraw from, for a party. */
export async function givePayoutAccount(
  admin: Admin,
  userId: string,
  accountName: string,
  last4: string,
): Promise<void> {
  await createPayoutAccount(admin, {
    userId,
    accountName,
    last4,
    recipientCode: `RCP_${last4}`,
  })
}

export { setPayoutClock, setSetting }
