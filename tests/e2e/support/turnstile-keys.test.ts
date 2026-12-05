import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { assertE2eNotInProduction, e2eModeEnabled, isProductionDeployment } from "@/lib/e2e"

import {
  TURNSTILE_TEST_SECRET_KEY,
  TURNSTILE_TEST_SITE_KEY,
  loadE2eEnv,
  parseDotenv,
  turnstileTestKeys,
} from "./env"

// The Turnstile test keys are the one thing in this suite that is deliberately
// not a placeholder: Cloudflare publishes them, they pass in a real browser and
// they validate on the server call. Two things have to stay true about them:
//
//   1. they live only in the end-to-end environment, never in an environment file
//      a deployment could read;
//   2. the guard that refuses test configuration in production still refuses the
//      environment that carries them.
//
// This file is the check for both.

const ROOT = process.cwd()

function envFiles(): string[] {
  return readdirSync(ROOT).filter((name) => name.startsWith(".env"))
}

describe("the Turnstile keys the end-to-end suite runs with", () => {
  it("are Cloudflare's published test pair, read from the example file", () => {
    const keys = turnstileTestKeys(loadE2eEnv())

    expect(keys.siteKey).toBe(TURNSTILE_TEST_SITE_KEY)
    expect(keys.secretKey).toBe(TURNSTILE_TEST_SECRET_KEY)
  })

  it("are the values Cloudflare documents, not a lookalike", () => {
    // A test sitekey is "1x" followed by twenty zeroes and "AA"; the matching
    // secret is "1x" followed by thirty zeroes and "AA". Asserting the shape as
    // well as the string means a typo cannot pass by being copied into both
    // places that hold it.
    expect(TURNSTILE_TEST_SITE_KEY).toMatch(/^1x0{20}AA$/)
    expect(TURNSTILE_TEST_SECRET_KEY).toMatch(/^1x0{31}AA$/)
  })

  it("appear in no environment file except the end-to-end one", () => {
    const others = envFiles().filter((name) => name !== ".env.e2e.example" && name !== ".env.e2e")

    // The list is asserted so a new environment file cannot slip past the scan
    // without somebody looking at it.
    for (const name of others) {
      const contents = readFileSync(join(ROOT, name), "utf8")

      expect(contents, `${name} must not carry the Turnstile test sitekey`).not.toContain(
        TURNSTILE_TEST_SITE_KEY,
      )
      expect(contents, `${name} must not carry the Turnstile test secret`).not.toContain(
        TURNSTILE_TEST_SECRET_KEY,
      )
    }

    expect(others).toContain(".env.example")
  })

  it("are refused when the app environment says production", () => {
    const env = {
      ...loadE2eEnv(),
      NEXT_PUBLIC_APP_ENV: "production",
      VERCEL_ENV: undefined,
    }

    expect(e2eModeEnabled(env)).toBe(true)
    expect(isProductionDeployment(env)).toBe(true)
    expect(() => assertE2eNotInProduction(env)).toThrow(/E2E_MODE is set in a production/)
  })

  it("are refused when only Vercel says production", () => {
    const env = {
      ...loadE2eEnv(),
      NEXT_PUBLIC_APP_ENV: "preview",
      VERCEL_ENV: "production",
    }

    expect(isProductionDeployment(env)).toBe(true)
    expect(() => assertE2eNotInProduction(env)).toThrow(/E2E_MODE is set in a production/)
  })

  it("are accepted outside production", () => {
    const env = { ...loadE2eEnv(), NEXT_PUBLIC_APP_ENV: "development", VERCEL_ENV: undefined }

    expect(() => assertE2eNotInProduction(env)).not.toThrow()
  })

  it("are the only keys the loader accepts", () => {
    const example = parseDotenv(readFileSync(join(ROOT, ".env.e2e.example"), "utf8"))

    expect(() =>
      turnstileTestKeys({ ...example, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAaRealSitekey" }),
    ).toThrow(/must be Cloudflare's test sitekey/)

    expect(() =>
      turnstileTestKeys({ ...example, TURNSTILE_SECRET_KEY: "0x4AAAAAAAaRealSecret" }),
    ).toThrow(/must be Cloudflare's test secret/)

    expect(() =>
      turnstileTestKeys({ ...example, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "" }),
    ).toThrow(/missing NEXT_PUBLIC_TURNSTILE_SITE_KEY/)
  })
})
