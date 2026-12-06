import "server-only"

import { randomUUID } from "node:crypto"

import { getPublicEnv } from "@/lib/env"

// Does the live Supabase project actually redeem the Turnstile token?
//
// The sign-in, sign-up and password reset actions hand a token to Supabase as
// `options.captchaToken`, and Supabase redeems it only while CAPTCHA protection
// is switched on in the project. That setting lives in a dashboard this code
// cannot read, so a project with the toggle off silently ignores every token and
// the widget protects nothing. Nothing in the codebase can tell the difference,
// because both projects answer the app the same way.
//
// The probe asks the project directly. It makes one password sign-in attempt
// against Supabase's own Auth REST endpoint with:
//
//   * an address under example.invalid, which RFC 2606 reserves and which no
//     mailbox can ever own, so no real account is touched;
//   * a password generated here and thrown away, never stored and never logged;
//   * a deliberately invalid captcha token, so a project that checks it must
//     refuse.
//
// What the answer means (see docs/auth-setup.md for the pages this came from):
//
//   captcha_failed       the project checked the token and refused it, so
//                        CAPTCHA protection is ENFORCED;
//   invalid_credentials  the project reached the account lookup, which means it
//                        ignored the token, so protection is NOT ENFORCED;
//   anything else        the answer says nothing about the setting: COULD NOT
//                        CHECK. This is never treated as a pass.
//
// Nothing here logs, returns or audits the address, the password or the token:
// the only thing that leaves this module is a verdict, a reason word and the
// HTTP status.

/**
 * The Auth REST endpoint the browser client uses for a password sign-in. The
 * `grant_type` is what makes Supabase check the captcha: pkce, refresh_token and
 * id_token are exempt, password is not.
 */
export const AUTH_CAPTCHA_PROBE_PATH = "/auth/v1/token?grant_type=password"

/** Five seconds, one attempt, no retry. */
export const AUTH_CAPTCHA_PROBE_TIMEOUT_MS = 5_000

/**
 * A reserved, non-routable address. `.invalid` is set aside by RFC 2606 and can
 * never be registered or delivered to, so this probe cannot reach a person.
 */
export const AUTH_CAPTCHA_PROBE_ADDRESS = "affilova-captcha-probe@example.invalid"

/**
 * The token sent on purpose. Cloudflare Turnstile tokens are long base64url
 * strings; this is not one, and no project can redeem it, so a project that
 * verifies captchas must answer `captcha_failed`.
 */
export const AUTH_CAPTCHA_PROBE_INVALID_TOKEN = "affilova-probe-invalid"

/** The audit_log action every run is recorded under. */
export const AUTH_CAPTCHA_PROBE_AUDIT_ACTION = "ops.auth_captcha_probe"

/** The error code Supabase documents for a CAPTCHA it would not verify. */
export const CAPTCHA_FAILED_CODE = "captcha_failed"

/** The error code Supabase answers a password sign-in with when it is refused. */
export const INVALID_CREDENTIALS_CODE = "invalid_credentials"

export type CaptchaProbeVerdict = "enforced" | "not_enforced" | "could_not_check"

/**
 * Why the probe reached its verdict. The first two are the documented answers;
 * the rest are the ways the probe could not get one.
 */
export type CaptchaProbeReason =
  | "captcha_failed"
  | "invalid_credentials"
  | "timeout"
  | "network"
  | "rate_limited"
  | "server_error"
  | "unauthorized"
  | "unexpected_response"
  | "not_configured"

export interface CaptchaProbeAnswer {
  verdict: CaptchaProbeVerdict
  reason: CaptchaProbeReason
  /** The HTTP status, or null when no response arrived. Never the body. */
  status: number | null
}

/** One recorded run: the verdict, and when it was written to the audit log. */
export interface CaptchaProbeRun extends CaptchaProbeAnswer {
  ranAt: string
}

export interface AuthCaptchaProbeDeps {
  /** The project URL, `https://<project-ref>.supabase.co`. */
  supabaseUrl: string
  /** The anon key. Public by design, and still never logged. */
  anonKey: string
  /** Injected so the tests need no network. */
  fetch: typeof fetch
  timeoutMs?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The `error_code` of a Supabase error body, or null when there is not one. */
function errorCodeOf(body: unknown): string | null {
  if (!isRecord(body)) {
    return null
  }

  const code = body.error_code

  return typeof code === "string" && code !== "" ? code : null
}

/**
 * What one answer from the Auth endpoint means for the project's setting.
 *
 * Pure, so every shape Supabase can answer with is a row in a table test. The
 * order matters: a documented error code is read before the status, because
 * Supabase answers both of these refusals with 400.
 */
export function classifyCaptchaProbeAnswer(status: number, body: unknown): CaptchaProbeAnswer {
  const code = errorCodeOf(body)

  if (code === CAPTCHA_FAILED_CODE) {
    return { verdict: "enforced", reason: "captcha_failed", status }
  }

  if (code === INVALID_CREDENTIALS_CODE) {
    return { verdict: "not_enforced", reason: "invalid_credentials", status }
  }

  // Our own limiter is not this: Supabase's is a 429, and it says nothing about
  // whether the token would have been checked.
  if (status === 429) {
    return { verdict: "could_not_check", reason: "rate_limited", status }
  }

  if (status >= 500) {
    return { verdict: "could_not_check", reason: "server_error", status }
  }

  // A refused key is a deployment problem, not a security answer.
  if (status === 401 || status === 403) {
    return { verdict: "could_not_check", reason: "unauthorized", status }
  }

  // Everything else: a 200 with a session, a validation error, a body that is
  // not JSON, an address the project dislikes. None of it proves the token was
  // checked, so none of it is a pass.
  return { verdict: "could_not_check", reason: "unexpected_response", status }
}

/** Read a JSON body, or null when it is not JSON. The text is never returned. */
function readJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function probeUrl(supabaseUrl: string): string | null {
  const trimmed = supabaseUrl.trim().replace(/\/+$/, "")

  if (trimmed === "") {
    return null
  }

  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    return null
  }

  return `${trimmed}${AUTH_CAPTCHA_PROBE_PATH}`
}

/**
 * One sign-in attempt, and what it says about the project's setting.
 *
 * Never throws: a refused connection, a timeout and an unreadable body are all
 * answers of "could not check". The request carries the anon key as `apikey`
 * only: an Authorization header would be read as an admin credential, and
 * Supabase skips the captcha check for those, which would make the probe lie.
 */
export async function probeAuthCaptcha(deps: AuthCaptchaProbeDeps): Promise<CaptchaProbeAnswer> {
  const url = probeUrl(deps.supabaseUrl)

  if (url === null || deps.anonKey.trim() === "") {
    return { verdict: "could_not_check", reason: "not_configured", status: null }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? AUTH_CAPTCHA_PROBE_TIMEOUT_MS)

  try {
    const response = await deps.fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: deps.anonKey,
      },
      body: JSON.stringify({
        email: AUTH_CAPTCHA_PROBE_ADDRESS,
        password: `probe-${randomUUID()}-${randomUUID()}`,
        gotrue_meta_security: { captcha_token: AUTH_CAPTCHA_PROBE_INVALID_TOKEN },
      }),
      signal: controller.signal,
      cache: "no-store",
    })

    const text = await response.text()

    return classifyCaptchaProbeAnswer(response.status, readJson(text))
  } catch {
    // An aborted request is the timeout; anything else is the network.
    return controller.signal.aborted
      ? { verdict: "could_not_check", reason: "timeout", status: null }
      : { verdict: "could_not_check", reason: "network", status: null }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The probe with this deployment's project URL and anon key.
 *
 * A missing or malformed environment is "could not check", never a pass.
 */
export async function runAuthCaptchaProbe(): Promise<CaptchaProbeAnswer> {
  try {
    const env = getPublicEnv()

    return await probeAuthCaptcha({
      supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
      anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      fetch: globalThis.fetch,
    })
  } catch {
    return { verdict: "could_not_check", reason: "not_configured", status: null }
  }
}

const VERDICTS: readonly CaptchaProbeVerdict[] = ["enforced", "not_enforced", "could_not_check"]

const REASONS: readonly CaptchaProbeReason[] = [
  "captcha_failed",
  "invalid_credentials",
  "timeout",
  "network",
  "rate_limited",
  "server_error",
  "unauthorized",
  "unexpected_response",
  "not_configured",
]

/**
 * The last run, read back from its audit row.
 *
 * The row is written by this app, but it is still data: a row this code cannot
 * read is no run at all, rather than a verdict guessed from a missing field.
 */
export function parseCaptchaProbeAuditRow(row: unknown): CaptchaProbeRun | null {
  if (!isRecord(row)) {
    return null
  }

  const ranAt = row.created_at
  const after = row.after

  if (typeof ranAt !== "string" || !isRecord(after)) {
    return null
  }

  const verdict = after.verdict
  const reason = after.reason
  const status = after.status

  if (typeof verdict !== "string" || !VERDICTS.includes(verdict as CaptchaProbeVerdict)) {
    return null
  }

  if (typeof reason !== "string" || !REASONS.includes(reason as CaptchaProbeReason)) {
    return null
  }

  return {
    verdict: verdict as CaptchaProbeVerdict,
    reason: reason as CaptchaProbeReason,
    status: typeof status === "number" ? status : null,
    ranAt,
  }
}
