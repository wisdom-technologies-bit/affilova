import { readFileSync } from "node:fs"
import { join } from "node:path"

// The end-to-end environment, read once.
//
// Three rules:
//   * .env.e2e is loaded if it exists, and .env.e2e.example is never written to;
//   * a real .env.local or .env is never read, so a developer's live keys can
//     never reach a test run;
//   * a missing value is an error naming the variable, not a silent default.

export type E2eEnv = Record<string, string>

const ROOT = process.cwd()

/** A minimal dotenv parser: KEY=VALUE, # comments, optional quotes. */
export function parseDotenv(source: string): E2eEnv {
  const values: E2eEnv = {}

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()

    if (line === "" || line.startsWith("#")) {
      continue
    }

    const separator = line.indexOf("=")

    if (separator <= 0) {
      continue
    }

    const key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1)
    }

    values[key] = value
  }

  return values
}

/** The file the suite reads, or the example if no local copy exists. */
export function loadE2eEnv(): E2eEnv {
  const local = join(ROOT, ".env.e2e")
  const example = join(ROOT, ".env.e2e.example")

  let source: string

  try {
    source = readFileSync(local, "utf8")
  } catch {
    source = readFileSync(example, "utf8")
  }

  const parsed = parseDotenv(source)

  // E2E_APP_URL is the one address every scenario uses. It is derived from the
  // public app URL when it is not set, so a spec can never build "undefined/path"
  // and quietly assert a 404.
  if (parsed.E2E_APP_URL === undefined || parsed.E2E_APP_URL === "") {
    const base = parsed.NEXT_PUBLIC_APP_URL ?? `http://127.0.0.1:${parsed.E2E_APP_PORT ?? "3000"}`
    parsed.E2E_APP_URL = base.replace(/\/+$/, "")
  }

  return parsed
}

/** One required value, by name. */
export function requireValue(env: E2eEnv, name: string): string {
  const value = env[name]

  if (value === undefined || value === "") {
    throw new Error(`the end-to-end environment is missing ${name}`)
  }

  return value
}

/**
 * Cloudflare's published Turnstile test pair.
 *
 * The sitekey always passes in a real browser and the secret always validates on
 * the server call, which is what lets the suite drive the real sign-in and
 * checkout forms instead of a seam. Recorded from
 * https://developers.cloudflare.com/turnstile/troubleshooting/testing/ and
 * explained in docs/e2e.md.
 */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA"

export const TURNSTILE_TEST_SECRET_KEY = "1x0000000000000000000000000000000AA"

export interface TurnstileTestKeys {
  siteKey: string
  secretKey: string
}

/**
 * The Turnstile pair this run is configured with, refusing anything else.
 *
 * A real sitekey or a real secret here would put a live challenge in front of
 * every form and redeem tokens against Cloudflare's production service, so the
 * only accepted answer is the published test pair. A missing value is refused
 * too: without the sitekey the widget fails closed and every form that needs a
 * token stays disabled.
 */
export function turnstileTestKeys(env: E2eEnv): TurnstileTestKeys {
  const siteKey = requireValue(env, "NEXT_PUBLIC_TURNSTILE_SITE_KEY")
  const secretKey = requireValue(env, "TURNSTILE_SECRET_KEY")

  if (siteKey !== TURNSTILE_TEST_SITE_KEY) {
    throw new Error(
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY must be Cloudflare's test sitekey " +
        `(${TURNSTILE_TEST_SITE_KEY}). See docs/e2e.md.`,
    )
  }

  if (secretKey !== TURNSTILE_TEST_SECRET_KEY) {
    throw new Error(
      "TURNSTILE_SECRET_KEY must be Cloudflare's test secret " +
        `(${TURNSTILE_TEST_SECRET_KEY}). See docs/e2e.md.`,
    )
  }

  return { siteKey, secretKey }
}

/** The base URL of the app under test. */
export function appUrl(env: E2eEnv): string {
  return requireValue(env, "NEXT_PUBLIC_APP_URL").replace(/\/+$/, "")
}

/** The base URL of the fake Paystack, for the control API. */
export function fakePaystackUrl(env: E2eEnv): string {
  return requireValue(env, "E2E_PAYSTACK_BASE_URL").replace(/\/+$/, "")
}

/** The base URL of the fake Brevo, for the control API. */
export function fakeBrevoUrl(env: E2eEnv): string {
  const endpoint = requireValue(env, "E2E_BREVO_BASE_URL")
  const url = new URL(endpoint)

  return url.origin
}
