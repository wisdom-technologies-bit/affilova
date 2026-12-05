"use server"

import { catalogErrorMessage, GENERIC_ERROR } from "@/lib/catalog/errors"
import { staffAal2Failure } from "@/lib/identity/mfa"
import { can } from "@/lib/identity/permissions"
import { getAuthUser, getUserRoles } from "@/lib/identity/session"
import { logger } from "@/lib/logger"
import { rateLimit, rateLimitKey } from "@/lib/rate-limit"
import {
  AUTH_CAPTCHA_PROBE_AUDIT_ACTION,
  parseCaptchaProbeAuditRow,
  runAuthCaptchaProbe,
  type CaptchaProbeRun,
} from "@/lib/security/auth-captcha-probe"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

// The two actions behind the "Sign-in bot protection" card.
//
//   getAuthCaptchaProbeStateAction  admin only. Reads the last audit row, so the
//                                   card can say when the probe last ran and
//                                   what it found without running it again.
//   runAuthCaptchaProbeAction       admin only, one a minute, audited. Makes one
//                                   sign-in attempt against the project's Auth
//                                   endpoint and records the verdict.
//
// Both are admin only, and both check the second factor here rather than on the
// page: a server action is an HTTP endpoint of its own, so calling it directly
// would skip a page-level redirect.
//
// The audit row holds who ran it, when, and the verdict with its reason and
// status. It never holds the probe address, the password or the token.

/** One run a minute, counted in Postgres so every instance shares the count. */
const PROBE_LIMIT = 1
const PROBE_WINDOW_SECONDS = 60

export type CaptchaProbeStateResult =
  | { ok: true; lastRun: CaptchaProbeRun | null }
  | { ok: false; error: string }

export type CaptchaProbeRunResult = { ok: true; run: CaptchaProbeRun } | { ok: false; error: string }

type AdminGuard = { ok: true; userId: string } | { ok: false; error: string }

/** Signed in, admin, and past the second factor. Anything else is refused. */
async function requireAdmin(): Promise<AdminGuard> {
  const user = await getAuthUser()

  if (user === null) {
    return { ok: false, error: catalogErrorMessage("not_authenticated") }
  }

  const roles = await getUserRoles(user.id)

  if (!can(roles, "roles:grant") || !roles.includes("admin")) {
    return { ok: false, error: catalogErrorMessage("forbidden") }
  }

  const mfa = await staffAal2Failure("/admin")

  if (mfa !== null) {
    return { ok: false, error: mfa }
  }

  return { ok: true, userId: user.id }
}

/**
 * The last run, or none.
 *
 * A read failure is not a verdict: the card says it could not read the history
 * rather than showing a chip that claims the setting is fine.
 */
export async function getAuthCaptchaProbeStateAction(): Promise<CaptchaProbeStateResult> {
  const guard = await requireAdmin()

  if (!guard.ok) {
    return guard
  }

  try {
    const { data, error } = await getSupabaseAdminClient()
      .from("audit_log")
      .select("created_at, after")
      .eq("action", AUTH_CAPTCHA_PROBE_AUDIT_ACTION)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error !== null) {
      logger.error("auth_captcha_probe_state_failed", { reason: error.code ?? "unknown" })

      return { ok: false, error: GENERIC_ERROR }
    }

    const row: unknown = data

    return { ok: true, lastRun: parseCaptchaProbeAuditRow(row) }
  } catch (error) {
    logger.error("auth_captcha_probe_state_failed", {
      reason: error instanceof Error ? error.name : "unknown",
    })

    return { ok: false, error: GENERIC_ERROR }
  }
}

/**
 * Run the probe once and record it.
 *
 * The limiter denies rather than allows when it cannot count: this action makes
 * an outbound request to the auth service, and a limiter that fails open is no
 * limiter.
 */
export async function runAuthCaptchaProbeAction(): Promise<CaptchaProbeRunResult> {
  const guard = await requireAdmin()

  if (!guard.ok) {
    return guard
  }

  const limit = await rateLimit({
    key: rateLimitKey(["ops", "auth-captcha-probe", guard.userId]),
    limit: PROBE_LIMIT,
    windowSeconds: PROBE_WINDOW_SECONDS,
    onError: "deny",
  })

  if (!limit.allowed) {
    return { ok: false, error: catalogErrorMessage("rate_limited") }
  }

  const answer = await runAuthCaptchaProbe()

  if (answer.verdict === "could_not_check") {
    // The reason word only: no address, no token, no response body.
    logger.warn("auth_captcha_probe_inconclusive", { reason: answer.reason, status: answer.status })
  }

  const now = new Date().toISOString()

  const { data, error } = await getSupabaseAdminClient()
    .from("audit_log")
    .insert({
      actor_id: guard.userId,
      action: AUTH_CAPTCHA_PROBE_AUDIT_ACTION,
      entity_type: "auth",
      entity_id: "captcha_probe",
      after: {
        verdict: answer.verdict,
        reason: answer.reason,
        status: answer.status,
      },
    })
    .select("created_at")
    .maybeSingle()

  if (error !== null) {
    // The operator asked what the project does; the answer is real whether or
    // not the record of it was written, so it is still returned.
    logger.error("auth_captcha_probe_audit_failed", { reason: error.code ?? "unknown" })
  }

  const recorded: unknown = data
  const ranAt =
    typeof recorded === "object" &&
    recorded !== null &&
    typeof (recorded as { created_at?: unknown }).created_at === "string"
      ? ((recorded as { created_at: string }).created_at)
      : now

  return { ok: true, run: { ...answer, ranAt } }
}
