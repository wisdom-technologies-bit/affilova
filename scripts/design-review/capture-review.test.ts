import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { chromium } from "@playwright/test"
import { describe, expect, it } from "vitest"

import { failuresFor, type ReviewResult } from "./assertions"

// Take the review screenshots for the palette and the notification centre.
//
// Same rule as the marketplace pass (scripts/design-review/assertions.ts): a page
// is captured only if it reports Inter, no broken image, no console error, no
// horizontal overflow, no contrast failure and no layout shift. A page that fails
// produces no file and a line naming the assertion.
//
// It drives Playwright's Chromium rather than the DevTools socket in capture.mjs
// because the palette has a 390px layout to prove, and headless Chrome will not
// make a window narrower than 500px: a real 390px viewport needs
// Emulation.setDeviceMetricsOverride, which Playwright does and the command line
// does not. Playwright is already a dev dependency of this repository.
//
//   SCREENS=1 pnpm vitest run scripts/design-review/capture-review.test.ts
//
// The pages are the ones render-search.test.ts writes.

const PAGES = [
  "palette",
  "palette-results",
  "palette-empty",
  "palette-offline",
  "palette-ai",
  "notifications",
  "notifications-empty",
] as const

const SIZES = [
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "768x1024", width: 768, height: 1024 },
  { label: "390x844", width: 390, height: 844 },
]

const HTML = join(process.cwd(), "docs/design-review/notifications-search/html")
const OUT = join(process.cwd(), "docs/design-review/notifications-search")

describe.skipIf(process.env.SCREENS !== "1")("the review screenshots", () => {
  it("captures every page at every size, and refuses a page that fails a check", async () => {
    mkdirSync(OUT, { recursive: true })

    // The installed browser is one revision behind the Playwright build that
    // looks for it, so the executable is named explicitly rather than fetched:
    // no download, no new dependency, the same Chromium.
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH ?? "/root/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome",
    })
    const refused: string[] = []
    const captured: string[] = []

    try {
      for (const name of PAGES) {
        for (const size of SIZES) {
          const context = await browser.newContext({
            viewport: { width: size.width, height: size.height },
            deviceScaleFactor: 1,
            reducedMotion: "reduce",
          })
          const page = await context.newPage()
          const consoleErrors: string[] = []

          page.on("console", (message) => {
            if (message.type() === "error") {
              consoleErrors.push(message.text().slice(0, 200))
            }
          })
          page.on("pageerror", (error) => {
            consoleErrors.push(String(error.message).slice(0, 200))
          })

          await page.goto(`file://${join(HTML, `${name}.html`)}`, { waitUntil: "load" })
          await page.waitForFunction("window.__reviewResult !== undefined", undefined, { timeout: 10_000 })
          await page.waitForTimeout(400)

          const result = (await page.evaluate("window.__reviewResult")) as ReviewResult | null
          const failures = failuresFor(result, size, consoleErrors, null)

          if (failures.length > 0) {
            refused.push(`${name} at ${size.label}: ${failures.join(" | ")}`)

            await context.close()

            continue
          }

          await page.screenshot({ path: join(OUT, `${name}--${size.label}.png`) })
          captured.push(`${name} at ${size.label}`)

          await context.close()
        }
      }
    } finally {
      await browser.close()
    }

    writeFileSync(
      join(OUT, "capture-report.json"),
      `${JSON.stringify({ captured, refused }, null, 2)}\n`,
    )

    expect(refused).toEqual([])
    expect(captured).toHaveLength(PAGES.length * SIZES.length)
  }, 180_000)
})
