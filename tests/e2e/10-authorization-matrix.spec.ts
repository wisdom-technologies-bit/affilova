import { TURNSTILE_BLOCKED, expect, test } from "./support/fixtures"
import type { Role } from "./support/supabase"

// Go/no-go item: no unauthenticated route returns private data, and every role
// is refused what it must not reach.
//
// Every host is asked for one of its own pages by every role. The answer must be
// one of: the page (200), a redirect to sign in, or a 403/404. A 200 on an admin
// page for a customer is the failure this exists to catch.

const HOST_PAGES: { role: Role | "anonymous"; path: string; host: string; expect: "allowed" | "refused" }[] = [
  { role: "anonymous", path: "/hosts/account", host: "account", expect: "refused" },
  { role: "anonymous", path: "/hosts/affiliate", host: "affiliate", expect: "refused" },
  { role: "anonymous", path: "/hosts/merchant", host: "merchant", expect: "refused" },
  { role: "anonymous", path: "/hosts/admin", host: "admin", expect: "refused" },
  { role: "customer", path: "/hosts/account", host: "account", expect: "allowed" },
  { role: "customer", path: "/hosts/admin", host: "admin", expect: "refused" },
  { role: "customer", path: "/hosts/affiliate", host: "affiliate", expect: "refused" },
  { role: "affiliate", path: "/hosts/affiliate", host: "affiliate", expect: "allowed" },
  { role: "affiliate", path: "/hosts/admin", host: "admin", expect: "refused" },
  { role: "vendor", path: "/hosts/merchant", host: "merchant", expect: "allowed" },
  { role: "vendor", path: "/hosts/admin", host: "admin", expect: "refused" },
  { role: "support", path: "/hosts/admin", host: "admin", expect: "allowed" },
  { role: "moderator", path: "/hosts/admin", host: "admin", expect: "allowed" },
  { role: "finance", path: "/hosts/admin", host: "admin", expect: "allowed" },
  { role: "admin", path: "/hosts/admin", host: "admin", expect: "allowed" },
]

test.describe("the authorization matrix", () => {
  for (const row of HOST_PAGES) {
    test(`${row.role} asking for the ${row.host} host is ${row.expect}`, async ({
      env,
      page,
      makeUser,
      signIn,
      context,
    }) => {
      // Every non-anonymous row needs a session, and signing in is behind
      // Turnstile today, so those rows are known failures rather than silent
      // passes. The anonymous rows run for real.
      if (row.role !== "anonymous") {
        test.fixme(true, TURNSTILE_BLOCKED)
      }

      if (row.role !== "anonymous") {
        const user = await makeUser(row.role, `Matrix ${row.role}`)
        await signIn(user)
      }

      const host = env[`NEXT_PUBLIC_HOST_${row.host.toUpperCase()}`] ?? env.E2E_APP_URL

      await context.addCookies([{ name: "e2e-host", value: row.host, url: env.E2E_APP_URL }])

      const response = await page.goto(`${env.E2E_APP_URL}${row.path}`, { waitUntil: "domcontentloaded" })
      const status = response?.status() ?? 0

      if (row.expect === "allowed") {
        expect(status, `${row.role} was refused ${row.path} on ${host}`).toBeLessThan(400)
      } else {
        // Refused means a redirect to sign in, or a 403/404. A 200 is the bug.
        const refused = status === 403 || status === 404 || /\/sign-in/.test(page.url())
        expect(refused, `${row.role} reached ${row.path} with ${status}`).toBe(true)
      }
    })
  }
})

test("staff without a second factor cannot reach an admin page", async ({ makeUser, signIn, page, env }) => {
  test.fixme(true, TURNSTILE_BLOCKED)

  const staff = await makeUser("admin", "No Second Factor")
  await signIn(staff)

  await page.goto(`${env.E2E_APP_URL}/hosts/admin/finance`, { waitUntil: "domcontentloaded" })

  // Whatever the app does today, it must not be the finance page itself.
  expect(page.url()).not.toContain("/hosts/admin/finance")
})
