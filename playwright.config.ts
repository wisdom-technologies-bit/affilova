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

export default defineConfig({
  testDir: "./tests/e2e",
  // Only the specs. The support folder holds Vitest contract tests and helpers,
  // and Playwright's default pattern would try to run them as browser tests.
  testMatch: "**/*.spec.ts",
  // The fakes and the database are shared, and every scenario makes its own
  // data, so the files can run together. Two workers keeps the memory ceiling of
  // a small CI runner comfortable while still proving parallel safety.
  fullyParallel: true,
  workers: process.env.CI === "true" ? 2 : 2,
  forbidOnly: process.env.CI === "true",
  retries: process.env.CI === "true" ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI === "true" ? [["list"], ["html", { open: "never" }]] : [["list"]],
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
