import { describe, expect, it } from "vitest"

import {
  E2E_MODE_VALUE,
  assertE2eNotInProduction,
  brevoEndpointOverride,
  e2eModeEnabled,
  e2eOverrides,
  isProductionDeployment,
  paystackBaseUrlOverride,
  type EnvLike,
} from "./e2e"

// The guard is the only reason a fake provider can ever be reached, so it is
// tested as a table: every combination of the three inputs that matter, with
// the exact answer each must produce. A regression here is a production
// incident, not a test failure.

const PAYSTACK = "http://127.0.0.1:4001"
const BREVO = "http://127.0.0.1:4002/v3/smtp/email"

interface Case {
  name: string
  env: EnvLike
  enabled: boolean
  production: boolean
  /** true when e2eOverrides must throw. */
  throws: boolean
  paystack?: string
  brevo?: string
}

const CASES: Case[] = [
  {
    name: "nothing set: the seams are off and nothing throws",
    env: {},
    enabled: false,
    production: false,
    throws: false,
  },
  {
    name: "E2E_MODE=1 in development: both overrides are honoured",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
      E2E_BREVO_BASE_URL: BREVO,
    },
    enabled: true,
    production: false,
    throws: false,
    paystack: PAYSTACK,
    brevo: BREVO,
  },
  {
    name: "E2E_MODE=1 in preview: both overrides are honoured",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "preview",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
      E2E_BREVO_BASE_URL: BREVO,
    },
    enabled: true,
    production: false,
    throws: false,
    paystack: PAYSTACK,
    brevo: BREVO,
  },
  {
    name: "E2E_MODE=1 with NEXT_PUBLIC_APP_ENV=production: refused",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "production",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
    },
    enabled: true,
    production: true,
    throws: true,
  },
  {
    name: "E2E_MODE=1 with VERCEL_ENV=production: refused even when the app env says preview",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "preview",
      VERCEL_ENV: "production",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
    },
    enabled: true,
    production: true,
    throws: true,
  },
  {
    name: "E2E_MODE=1 with VERCEL_ENV=production and no app env: refused",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      VERCEL_ENV: "production",
    },
    enabled: true,
    production: true,
    throws: true,
  },
  {
    name: "E2E_MODE=1 in production with no override URL: still refused, for the real reason",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "production",
    },
    enabled: true,
    production: true,
    throws: true,
  },
  {
    name: "E2E_MODE=true is not the magic value: seams stay off",
    env: {
      E2E_MODE: "true",
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
    },
    enabled: false,
    production: false,
    throws: false,
  },
  {
    name: "E2E_MODE=0 is off",
    env: { E2E_MODE: "0", NEXT_PUBLIC_APP_ENV: "development" },
    enabled: false,
    production: false,
    throws: false,
  },
  {
    name: "E2E_MODE with surrounding spaces is trimmed to the magic value",
    env: {
      E2E_MODE: "  1  ",
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
    },
    enabled: true,
    production: false,
    throws: false,
    paystack: PAYSTACK,
  },
  {
    name: "override URLs are ignored when E2E_MODE is unset",
    env: {
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
      E2E_BREVO_BASE_URL: BREVO,
    },
    enabled: false,
    production: false,
    throws: false,
  },
  {
    name: "E2E_MODE=1 with no override URLs: enabled, but both are undefined",
    env: { E2E_MODE: E2E_MODE_VALUE, NEXT_PUBLIC_APP_ENV: "development" },
    enabled: true,
    production: false,
    throws: false,
  },
  {
    name: "E2E_MODE=1 with only the Paystack override",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
    },
    enabled: true,
    production: false,
    throws: false,
    paystack: PAYSTACK,
  },
  {
    name: "E2E_MODE=1 with only the Brevo override",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_BREVO_BASE_URL: BREVO,
    },
    enabled: true,
    production: false,
    throws: false,
    brevo: BREVO,
  },
  {
    name: "a trailing slash is removed so the path joins cleanly",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_PAYSTACK_BASE_URL: "http://127.0.0.1:4001/",
    },
    enabled: true,
    production: false,
    throws: false,
    paystack: PAYSTACK,
  },
  {
    name: "a blank override reads as absent",
    env: {
      E2E_MODE: E2E_MODE_VALUE,
      NEXT_PUBLIC_APP_ENV: "development",
      E2E_PAYSTACK_BASE_URL: "   ",
    },
    enabled: true,
    production: false,
    throws: false,
  },
]

describe("the E2E seam guard", () => {
  for (const testCase of CASES) {
    it(testCase.name, () => {
      expect(e2eModeEnabled(testCase.env)).toBe(testCase.enabled)
      expect(isProductionDeployment(testCase.env)).toBe(testCase.production)

      if (testCase.throws) {
        expect(() => e2eOverrides(testCase.env)).toThrow(/E2E_MODE is set in a production/)
        expect(() => assertE2eNotInProduction(testCase.env)).toThrow(
          /E2E_MODE is set in a production/,
        )
        expect(() => paystackBaseUrlOverride(testCase.env)).toThrow(
          /E2E_MODE is set in a production/,
        )
        expect(() => brevoEndpointOverride(testCase.env)).toThrow(/E2E_MODE is set in a production/)

        return
      }

      expect(() => assertE2eNotInProduction(testCase.env)).not.toThrow()

      const overrides = e2eOverrides(testCase.env)

      expect(overrides.paystackBaseUrl).toBe(testCase.paystack)
      expect(overrides.brevoEndpoint).toBe(testCase.brevo)
      expect(paystackBaseUrlOverride(testCase.env)).toBe(testCase.paystack)
      expect(brevoEndpointOverride(testCase.env)).toBe(testCase.brevo)
    })
  }

  it("rejects an override that is not an absolute URL", () => {
    expect(() =>
      e2eOverrides({
        E2E_MODE: E2E_MODE_VALUE,
        NEXT_PUBLIC_APP_ENV: "development",
        E2E_PAYSTACK_BASE_URL: "127.0.0.1:4001",
      }),
    ).toThrow(/E2E_PAYSTACK_BASE_URL must be an absolute URL/)
  })

  it("rejects a non-http protocol", () => {
    expect(() =>
      e2eOverrides({
        E2E_MODE: E2E_MODE_VALUE,
        NEXT_PUBLIC_APP_ENV: "development",
        E2E_PAYSTACK_BASE_URL: "file:///etc/passwd",
      }),
    ).toThrow(/E2E_PAYSTACK_BASE_URL must be an http or https URL/)
  })

  it("names the Brevo variable when the Brevo override is malformed", () => {
    expect(() =>
      e2eOverrides({
        E2E_MODE: E2E_MODE_VALUE,
        NEXT_PUBLIC_APP_ENV: "development",
        E2E_BREVO_BASE_URL: "not a url",
      }),
    ).toThrow(/E2E_BREVO_BASE_URL/)
  })

  it("reports the production problem before a malformed URL", () => {
    // The order is deliberate: a production deployment with E2E_MODE set has one
    // problem, and it is not the shape of the URL.
    expect(() =>
      e2eOverrides({
        E2E_MODE: E2E_MODE_VALUE,
        NEXT_PUBLIC_APP_ENV: "production",
        E2E_PAYSTACK_BASE_URL: "not a url",
      }),
    ).toThrow(/E2E_MODE is set in a production/)
  })

  it("does nothing at all when E2E_MODE is unset, even in production", () => {
    const env: EnvLike = {
      NEXT_PUBLIC_APP_ENV: "production",
      VERCEL_ENV: "production",
      E2E_PAYSTACK_BASE_URL: PAYSTACK,
    }

    expect(() => assertE2eNotInProduction(env)).not.toThrow()
    expect(e2eOverrides(env)).toEqual({})
  })
})
