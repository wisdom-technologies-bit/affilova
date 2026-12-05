import { expect, signInWithPassword, test, type AppName } from "./support/fixtures"
import type { Role } from "./support/supabase"

// Go/no-go item: no unauthenticated route returns private data, and every role
// is refused what it must not reach.
//
// Every role asks one app for its front page. The answer must be one of: the app
// (200), a redirect to sign in, a redirect to the role chooser, or a 403/404. A
// 200 on the admin app for a customer is the failure this exists to catch.
//
// The app is chosen the way the app itself chooses one: a host name, or — on the
// single address a local run has — the preview override cookie that names the
// same app (lib/host-routing.ts). Asking for /hosts/admin directly answers 404
// for everybody, which would prove nothing.

interface MatrixRow {
  role: Role
  app: AppName
  expect: "allowed" | "refused"
  /** What the row is about, for the failure message. */
  about: string
}

const ROWS: MatrixRow[] = [
  { role: "customer", app: "account", expect: "allowed", about: "the buyer's own app" },
  { role: "customer", app: "admin", expect: "refused", about: "the admin app" },
  { role: "customer", app: "affiliate", expect: "refused", about: "the affiliate app" },
  { role: "affiliate", app: "affiliate", expect: "allowed", about: "the affiliate's own app" },
  { role: "affiliate", app: "admin", expect: "refused", about: "the admin app" },
  { role: "vendor", app: "merchant", expect: "allowed", about: "the vendor's own app" },
  { role: "vendor", app: "admin", expect: "refused", about: "the admin app" },
  { role: "support", app: "admin", expect: "allowed", about: "the admin app, for staff" },
  { role: "moderator", app: "admin", expect: "allowed", about: "the admin app, for staff" },
  { role: "finance", app: "admin", expect: "allowed", about: "the admin app, for staff" },
  { role: "admin", app: "admin", expect: "allowed", about: "the admin app, for staff" },
]

/** The apps a signed-out visitor must never be let into. */
const APPS: AppName[] = ["account", "affiliate", "merchant", "admin"]

/** A redirect to sign in, to the role chooser, or a 403/404. A 200 is the bug. */
function isRefusal(url: string, status: number): boolean {
  return status === 403 || status === 404 || /\/sign-in/.test(url) || /\/start(?:[/?]|$)/.test(url)
}

// This block needs no database and no user: it is the sweep that must hold on
// every deployment, and it is the one part of the matrix that runs without a
// stack at all.
test.describe("a signed-out visitor", () => {
  for (const app of APPS) {
    test(`asking for ${app} is refused`, async ({ page, selectApp }) => {
      await selectApp(app)

      const response = await page.goto("/", { waitUntil: "domcontentloaded" })
      const status = response?.status() ?? 0

      expect(isRefusal(page.url(), status), `a signed-out visitor reached ${app} with ${status}`).toBe(
        true,
      )
    })
  }
})

test.describe("the authorization matrix", () => {
  for (const row of ROWS) {
    test(`${row.role} asking for ${row.app} is ${row.expect}`, async ({
      page,
      makeUser,
      signIn,
      selectApp,
    }) => {
      const user = await makeUser(row.role, `Matrix ${row.role}`)

      await signIn(user)
      await selectApp(row.app)

      const response = await page.goto("/", { waitUntil: "domcontentloaded" })
      const status = response?.status() ?? 0
      const url = page.url()

      if (row.expect === "allowed") {
        expect(status, `${row.role} was refused ${row.about}: ${url}`).toBeLessThan(400)
        expect(isRefusal(url, status), `${row.role} was sent away from ${row.about}: ${url}`).toBe(
          false,
        )
      } else {
        expect(isRefusal(url, status), `${row.role} reached ${row.about} with ${status}: ${url}`).toBe(
          true,
        )
      }
    })
  }
})

test("staff without a second factor cannot reach an admin page", async ({
  env,
  makeUser,
  page,
  selectApp,
}) => {
  // The rule this proves is only on when enforcement is on, which is what the
  // end-to-end environment sets. Without it the assertion below would be false
  // for a reason that has nothing to do with the app.
  expect(
    env.STAFF_MFA_ENFORCE,
    "STAFF_MFA_ENFORCE must be true in .env.e2e: this scenario proves the enforced rule",
  ).toBe("true")

  const staff = await makeUser("admin", "No Second Factor")

  // Signed in, but only with a password: no factor has ever been enrolled.
  await signInWithPassword(page, staff)

  await selectApp("admin")
  await page.goto("/finance", { waitUntil: "domcontentloaded" })

  // The admin app sends a staff session at AAL1 to enrolment, so the finance page
  // is never rendered.
  await expect(page).toHaveURL(/\/two-factor\/(enroll|verify)/)
  // By path, not by the whole URL: the page carries the original address as
  // ?next=, which is encoded and is not where the browser is.
  expect(new URL(page.url()).pathname).not.toContain("finance")
})
