import { defineConfig, devices } from "@playwright/test"

import { appUrl, fakeBrevoUrl, fakePaystackUrl, loadE2eEnv } from "./tests/e2e/support/env"

// Playwright configuration for the money loop.
//
// The app is NOT started here. scripts/e2e/run.mjs starts the database, the fake
// providers and the app, then runs Playwright against it. That keeps the order
// of operations explicit: a fake Paystack has to be listening before the app
// boots, or the app's first call would reach the real one.
//
// Traces and screenshots are kept only on failure, because a full trace of a
// passing run is tens of megabytes and nobody reads it.

const env = loadE2eEnv()
const baseURL = appUrl(env)

// GitHub sets CI=true. The one retry is for CI only: a shared runner is slower
// and noisier than a laptop, and a single flake should not fail a pull request —
// but a retry on a developer's machine would hide a real race, so there is none
// there.
const isCi = process.env.CI === "true" || process.env.CI === "1"

export default defineConfig({
  testDir: "./tests/e2e",
  // Only the specs. The support folder holds Vitest contract tests and helpers,
  // and Playwright's default pattern would try to run them as browser tests.
  testMatch: "**/*.spec.ts",
  // The fakes and the database are shared, and every scenario makes its own
  // data, so the files can run together. Two workers keeps the memory ceiling of
  // a small CI runner comfortable while still proving parallel safety.
  fullyParallel: true,
  workers: 2,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // The JSON report is what the workflow's job summary is built from, so it is
  // written on CI whatever the outcome. It holds titles, statuses and durations
  // only: no key, no address, no token.
  reporter: isCi
    ? [["list"], ["html", { open: "never" }], ["json", { outputFile: "playwright-report/results.json" }]]
    : [["list"]],
  outputDir: "test-results",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    // The suite never needs a real download, and a stray one would be noise.
    acceptDownloads: false,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  metadata: {
    fakePaystack: fakePaystackUrl(env),
    fakeBrevo: fakeBrevoUrl(env),
  },
})
