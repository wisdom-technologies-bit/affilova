import { test as base, expect, type Page } from "@playwright/test"

import { brevoControl, paystackControl, type BrevoControl, type PaystackControl } from "./control"
import { fakeBrevoUrl, fakePaystackUrl, loadE2eEnv, type E2eEnv } from "./env"
import {
  adminClient,
  assignRole,
  createAffiliate,
  createAffiliateLink,
  createLiveProduct,
  createPayoutAccount,
  createUser,
  createVendor,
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

export interface World {
  suffix: string
  buyer: CreatedUser
  vendor: CreatedUser
  affiliate: CreatedUser
  staff: CreatedUser
  productId: string
  fileId: string
  linkCode: string
}

export interface SeededUser extends CreatedUser {
  role: Role
}

export const test = base.extend<{
  env: E2eEnv
  admin: Admin
  paystack: PaystackControl
  brevo: BrevoControl
  world: World
  /** Create a user with a role, without signing in. */
  makeUser: (role: Role, name?: string) => Promise<SeededUser>
  /** Sign in through the real sign-in page. */
  signIn: (user: CreatedUser) => Promise<void>
}>({
  env: async ({}, use) => {
    await use(loadE2eEnv())
  },

  admin: async ({ env }, use) => {
    await use(adminClient(env))
  },

  paystack: async ({ env }, use) => {
    await use(paystackControl(fakePaystackUrl(env)))
  },

  brevo: async ({ env }, use) => {
    await use(brevoControl(fakeBrevoUrl(env)))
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

  signIn: async ({ page }, use) => {
    await use(async (user: CreatedUser) => {
      await signInWithPassword(page, user)
    })
  },
})

export { expect }

/**
 * Why some scenarios are marked as known failures.
 *
 * Signing in and checking out both pass through Cloudflare Turnstile, which
 * fails closed when no site key is configured. Without it the sign-in button
 * never enables and the purchase form never submits. Unblocking it needs a third
 * guarded seam (see docs/e2e-findings.md, finding 3), which is outside the
 * production changes this work was allowed to make.
 */
export const TURNSTILE_BLOCKED =
  "blocked by Turnstile: the sign-in and checkout forms fail closed with no site key (docs/e2e-findings.md finding 3)"

/**
 * Sign in through the real form, which is what a person does.
 *
 * The form is the same one production serves, so a broken sign-in is a failure
 * here rather than a surprise later.
 */
export async function signInWithPassword(page: Page, user: CreatedUser): Promise<void> {
  await page.goto("/sign-in")
  await page.getByLabel("Email").fill(user.email)
  await page.getByLabel("Password").fill(user.password)
  await page.getByRole("button", { name: /sign in/i }).click()
  // A signed-in visitor never stays on the sign-in page.
  await expect(page).not.toHaveURL(/\/sign-in/)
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
