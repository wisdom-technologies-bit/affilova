import { expect, test } from "./support/fixtures"

// Go/no-go item: the public pages a customer sees on day one load cleanly.

const PAGES = ["/", "/pricing", "/for-vendors", "/for-affiliates", "/how-it-works", "/marketplace"]

for (const path of PAGES) {
  test(`${path} answers 200 with no console errors`, async ({ page, env }) => {
    const errors: string[] = []
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text())
      }
    })
    page.on("pageerror", (error) => {
      errors.push(error.message)
    })

    const response = await page.goto(`${env.E2E_APP_URL}${path}`, { waitUntil: "domcontentloaded" })

    expect(response?.status(), `${path} answered ${response?.status()}`).toBe(200)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    expect(errors, `console errors on ${path}: ${errors.join(" | ")}`).toEqual([])
  })
}
