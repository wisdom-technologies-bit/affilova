import { TURNSTILE_BLOCKED, expect, test } from "./support/fixtures"

// Go/no-go item: repeated sign-in attempts are slowed or refused.
//
// Sign-in is a server action, not a form POST to a URL, so the only honest way to
// test it is the way a person (or a script) does it: fill the real form and press
// the real button, over and over. A POST to /sign-in only renders the page again
// and would prove nothing.

test("repeated wrong passwords stop being answered as ordinary failures", async ({ page, env }) => {
  test.fixme(true, TURNSTILE_BLOCKED)

  await page.goto(`${env.E2E_APP_URL}/sign-in`)

  // By id: the label carries a required marker, so an exact label match is
  // brittle in a way that has nothing to do with rate limiting.
  const email = page.locator("#sign-in-email")
  const password = page.locator("#sign-in-password")
  const submit = page.getByRole("button", { name: /sign in/i })

  // The form mounts on the client, so wait for it rather than racing it.
  await expect(email).toBeVisible({ timeout: 20_000 })

  const messages: string[] = []

  for (let attempt = 0; attempt < 8; attempt += 1) {
    await email.fill("rate-limit@e2e.test")
    await password.fill("definitely-wrong-password")
    await submit.click()

    // Wait for the form to answer, then read whatever it says.
    await expect(page.locator("[role='alert'], [aria-live='polite']").first()).toBeVisible({ timeout: 10_000 })
    messages.push((await page.locator("[role='alert'], [aria-live='polite']").first().innerText()).toLowerCase())

    if (/too many|try again|wait|slow down/.test(messages[messages.length - 1])) {
      // A refusal, which is the pass condition.
      expect(messages[messages.length - 1]).toMatch(/too many|try again|wait|slow down/)
      return
    }
  }

  // Eight identical "wrong password" answers means nothing slowed the attempt
  // down, and the go/no-go item is not met.
  const distinct = new Set(messages)
  expect(
    distinct.size,
    `eight wrong passwords all answered the same way: ${messages[0]}`,
  ).toBeGreaterThan(1)
})
