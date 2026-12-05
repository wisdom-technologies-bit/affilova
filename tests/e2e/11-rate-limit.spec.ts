import { expect, test } from "./support/fixtures"

// Go/no-go item: repeated sign-in attempts are slowed or refused.
//
// Sign-in is a server action, not a form POST to a URL, so the only honest way to
// test it is the way a person (or a script) does it: fill the real form and press
// the real button, over and over. A POST to /sign-in only renders the page again
// and would prove nothing.
//
// The form needs a Turnstile token before it can be submitted; the widget is
// rendered with Cloudflare's test sitekey, which passes in a real browser, so each
// attempt after the widget resets gets a fresh token exactly as a person's would.
//
// Two details keep this deterministic while the rest of the suite runs beside it:
//
//   * the attempts claim their own client address. app/auth/actions.ts reads the
//     first x-forwarded-for entry, and the per-address budget is ten, so without
//     this the suite's own sign-ins would spend it and the very first attempt
//     here could be refused for the wrong reason. 198.51.100.77 is TEST-NET-2,
//     reserved for documentation, so it cannot be a real visitor.
//   * the per-address budget is not what this proves: the per-account budget is
//     five, so the sixth attempt for one address is the one that must be refused
//     ("Too many attempts. Please wait a few minutes and try again."). The table
//     behind the limiter is shared with every other scenario and each of them
//     clears it as it starts, so the loop is allowed more than six attempts: a
//     clear can only set the counter back to zero, and the loop gives up only
//     when the budget is genuinely not being enforced.
//
// The pass condition is one sentence, and only that sentence. A generic
// "Something went wrong. Please try again." is a failure, not a pass: it means
// the attempt never reached the limiter at all.

const THROTTLED = /too many attempts/i
const OWN_ADDRESS = "198.51.100.77"
const ACCOUNT_BUDGET = 5
const ATTEMPT_CEILING = 24

test("repeated wrong passwords stop being answered as ordinary failures", async ({ page, env }) => {
  // The ceiling is 24 attempts and each one is a real form submission, so the
  // default minute is not enough when the limiter is the thing that is broken.
  test.setTimeout(180_000)

  // A fresh account per run, so a leftover counter cannot pre-empt the test.
  const emailAddress = `rate-limit-${Date.now()}@e2e.test`

  await page.setExtraHTTPHeaders({ "x-forwarded-for": OWN_ADDRESS })
  await page.goto(`${env.E2E_APP_URL}/sign-in`)

  // By id: the label carries a required marker, so an exact label match is
  // brittle in a way that has nothing to do with rate limiting.
  const email = page.locator("#sign-in-email")
  const password = page.locator("#sign-in-password")
  const submit = page.getByRole("button", { name: /sign in/i })
  const message = page.locator("[role='alert'], [aria-live='polite']").first()

  // The form mounts on the client, so wait for it rather than racing it.
  await expect(email).toBeVisible({ timeout: 20_000 })

  const answers: string[] = []

  for (let attempt = 1; attempt <= ATTEMPT_CEILING; attempt += 1) {
    await email.fill(emailAddress)
    await password.fill("definitely-wrong-password")

    // The button is disabled until the widget hands over a fresh token, which it
    // does on its own with the test sitekey.
    await expect(submit).toBeEnabled({ timeout: 20_000 })
    await submit.click()

    // Wait for the form to answer, then read whatever it says.
    await expect(message).toBeVisible({ timeout: 10_000 })

    const answer = (await message.innerText()).trim()

    answers.push(answer)

    if (THROTTLED.test(answer)) {
      // Refused after an ordinary wrong-password answer, which is the rule.
      expect(attempt, "the first attempt was already refused").toBeGreaterThan(1)

      return
    }
  }

  throw new Error(
    `${ATTEMPT_CEILING} wrong passwords for one address were never refused (the budget is ` +
      `${ACCOUNT_BUDGET}): ${JSON.stringify(answers.slice(0, 3))}. ` +
      "Either the limiter is not wired to sign-in, or Postgres is not reachable from the app.",
  )
})
