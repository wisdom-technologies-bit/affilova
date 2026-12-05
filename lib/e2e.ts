// The test seams. Nothing here changes money logic, validation or authorization.
//
// The problem the seams solve: the end-to-end tests must drive the real app
// against a fake Paystack and a fake Brevo. The alternative, injecting a fetch
// implementation, would need a code path that only exists in tests, and that
// path would then never be the one production runs. So instead two base URLs
// become overridable, and the override is guarded so hard that it cannot exist
// in a deployed environment.
//
// The guard has three independent parts, and all three must pass before an
// override is honoured:
//
//   1. E2E_MODE must be exactly "1". Any other value, including "true", is off.
//   2. The deployment must not be production. Vercel sets VERCEL_ENV, and the
//      app sets NEXT_PUBLIC_APP_ENV; either one saying "production" is enough
//      to refuse.
//   3. The override must be an absolute http(s) URL.
//
// This is the same shape as the Paystack live/test rule in lib/env.ts: the mode
// is derived from what is configured, never asserted by the caller, and a
// combination that cannot be right is an error rather than a guess. The
// difference is that this one is fatal at start-up: a production deployment
// that has E2E_MODE set is misconfigured in a way that could point real money
// traffic at a fake provider, so the process refuses to serve at all.

export type EnvLike = Record<string, string | undefined>

/** The only value that turns the seams on. Deliberately not "true". */
export const E2E_MODE_VALUE = "1"

/** The one environment that must never honour a seam. */
const PRODUCTION = "production"

function present(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined
  }

  const trimmed = value.trim()

  return trimmed === "" ? undefined : trimmed
}

/** Whether the test seams are switched on for this environment. */
export function e2eModeEnabled(source: EnvLike): boolean {
  return present(source.E2E_MODE) === E2E_MODE_VALUE
}

/**
 * Whether this deployment is production.
 *
 * Two independent signals are checked because they come from different places:
 * VERCEL_ENV is set by the platform, NEXT_PUBLIC_APP_ENV by us. If either says
 * production, the deployment is production. A missing variable is not
 * production, which keeps a developer's laptop and a CI job working.
 */
export function isProductionDeployment(source: EnvLike): boolean {
  return (
    present(source.VERCEL_ENV) === PRODUCTION ||
    present(source.NEXT_PUBLIC_APP_ENV) === PRODUCTION
  )
}

/**
 * Throws when E2E_MODE is set in production.
 *
 * Called once per server start (instrumentation.ts), so a misconfigured
 * production deployment fails loudly at boot instead of quietly sending live
 * traffic to a fake provider. Also called by the two readers below, so a route
 * that somehow runs without instrumentation still cannot use a seam.
 */
export function assertE2eNotInProduction(source: EnvLike): void {
  if (!e2eModeEnabled(source)) {
    return
  }

  if (isProductionDeployment(source)) {
    throw new Error(
      "E2E_MODE is set in a production deployment. The test seams must never be " +
        "active in production: unset E2E_MODE before deploying.",
    )
  }
}

function parseBaseUrl(name: string, raw: string | undefined): string | undefined {
  const value = present(raw)

  if (value === undefined) {
    return undefined
  }

  let url: URL

  try {
    url = new URL(value)
  } catch {
    throw new Error(`${name} must be an absolute URL, e.g. http://127.0.0.1:4001`)
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${name} must be an http or https URL.`)
  }

  return url.toString().replace(/\/+$/, "")
}

export interface E2eOverrides {
  /** Base URL for the fake Paystack, or undefined for the real one. */
  paystackBaseUrl?: string
  /** Endpoint for the fake Brevo, or undefined for the real one. */
  brevoEndpoint?: string
}

/**
 * The overrides in force, or an empty object.
 *
 * The order matters: the production check runs before any URL is read, so a
 * malformed override in production reports the real problem (E2E_MODE in
 * production) rather than a URL parse error.
 */
export function e2eOverrides(source: EnvLike): E2eOverrides {
  assertE2eNotInProduction(source)

  if (!e2eModeEnabled(source)) {
    return {}
  }

  const paystackBaseUrl = parseBaseUrl("E2E_PAYSTACK_BASE_URL", source.E2E_PAYSTACK_BASE_URL)
  const brevoEndpoint = parseBaseUrl("E2E_BREVO_BASE_URL", source.E2E_BREVO_BASE_URL)

  return {
    ...(paystackBaseUrl === undefined ? {} : { paystackBaseUrl }),
    ...(brevoEndpoint === undefined ? {} : { brevoEndpoint }),
  }
}

/** The Paystack base URL to use, or undefined to use the real one. */
export function paystackBaseUrlOverride(source: EnvLike = process.env): string | undefined {
  return e2eOverrides(source).paystackBaseUrl
}

/** The Brevo endpoint to use, or undefined to use the real one. */
export function brevoEndpointOverride(source: EnvLike = process.env): string | undefined {
  return e2eOverrides(source).brevoEndpoint
}
