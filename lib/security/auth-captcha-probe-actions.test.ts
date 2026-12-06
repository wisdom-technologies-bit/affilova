import { beforeEach, describe, expect, it, vi } from "vitest"

// The two admin actions behind the "Sign-in bot protection" card.
//
// What is checked here is the gate, not Supabase: who may run the probe, how
// often, what the audit row says, and that nothing about the attempt (address,
// password, token, key) reaches the logger or the row. The probe itself is real
// in these tests, with only its network stubbed, so a green run means the whole
// path from the action to the classification works.

const ADMIN = "11111111-1111-1111-1111-111111111111"
const SUPPORT = "22222222-2222-2222-2222-222222222222"
const MODERATOR = "33333333-3333-3333-3333-333333333333"
const FINANCE = "44444444-4444-4444-4444-444444444444"

const ANON_KEY = "anon-key-for-the-test"

const state = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  roles: [] as string[],
  mfaMessage: null as string | null,
  allowed: true,
  lastRow: null as unknown,
  readError: null as { code: string } | null,
  insertError: null as { code: string } | null,
  insertedRow: null as Record<string, unknown> | null,
  answer: { status: 400, body: { error_code: "captcha_failed", msg: "captcha request disallowed" } } as {
    status: number
    body: unknown
  },
  networkFails: false,
  envFails: false,
}))

vi.mock("@/lib/identity/session", () => ({
  getAuthUser: async () => state.user,
  getUserRoles: async () => state.roles,
}))

vi.mock("@/lib/identity/mfa", () => ({
  staffAal2Failure: async () => state.mfaMessage,
}))

vi.mock("@/lib/env", () => ({
  getPublicEnv: () => {
    if (state.envFails) {
      throw new Error("Invalid public environment variables")
    }

    return {
      NEXT_PUBLIC_SUPABASE_URL: "https://project-ref.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
    }
  },
}))

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const rateLimitCalls: { key: string; limit: number; windowSeconds: number; onError: string | undefined }[] = []

vi.mock("@/lib/rate-limit", () => ({
  rateLimitKey: (parts: readonly string[]) => parts.join("|"),
  rateLimit: async (options: {
    key: string
    limit: number
    windowSeconds: number
    onError?: string
  }) => {
    rateLimitCalls.push({
      key: options.key,
      limit: options.limit,
      windowSeconds: options.windowSeconds,
      onError: options.onError,
    })

    return { allowed: state.allowed, remaining: 0, resetAt: new Date("2026-12-05T10:01:00.000Z") }
  },
}))

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => ({
              maybeSingle: async () => ({
                data: state.lastRow,
                error: state.readError,
              }),
            }),
          }),
        }),
      }),
      insert: (row: Record<string, unknown>) => {
        state.insertedRow = { table, row }

        return {
          select: () => ({
            maybeSingle: async () => ({
              data: state.insertError === null ? { created_at: "2026-12-05T10:00:00.000Z" } : null,
              error: state.insertError,
            }),
          }),
        }
      },
    }),
  }),
}))

import { logger } from "@/lib/logger"
import {
  getAuthCaptchaProbeStateAction,
  runAuthCaptchaProbeAction,
} from "@/lib/security/auth-captcha-probe-actions"
import {
  AUTH_CAPTCHA_PROBE_ADDRESS,
  AUTH_CAPTCHA_PROBE_INVALID_TOKEN,
} from "@/lib/security/auth-captcha-probe"

function signInAs(id: string, roles: string[]): void {
  state.user = { id, email: "staff@example.test" }
  state.roles = roles
}

beforeEach(() => {
  state.user = null
  state.roles = []
  state.mfaMessage = null
  state.allowed = true
  state.lastRow = null
  state.readError = null
  state.insertError = null
  state.insertedRow = null
  state.networkFails = false
  state.envFails = false
  state.answer = { status: 400, body: { error_code: "captcha_failed", msg: "captcha request disallowed" } }
  rateLimitCalls.length = 0
  vi.mocked(logger.warn).mockClear()
  vi.mocked(logger.error).mockClear()

  vi.stubGlobal(
    "fetch",
    (async () => {
      if (state.networkFails) {
        throw new TypeError("fetch failed")
      }

      return new Response(JSON.stringify(state.answer.body), { status: state.answer.status })
    }) as typeof fetch,
  )
})

describe("who may run the probe", () => {
  it("refuses an anonymous caller before anything else happens", async () => {
    await expect(runAuthCaptchaProbeAction()).resolves.toEqual({
      ok: false,
      error: "Sign in to continue.",
    })

    expect(rateLimitCalls).toHaveLength(0)
    expect(state.insertedRow).toBeNull()
  })

  for (const [role, id] of [
    ["support", SUPPORT],
    ["moderator", MODERATOR],
    ["finance", FINANCE],
  ] as const) {
    it(`refuses a ${role} account`, async () => {
      signInAs(id, [role])

      await expect(runAuthCaptchaProbeAction()).resolves.toEqual({
        ok: false,
        error: "You do not have access to that.",
      })

      expect(rateLimitCalls).toHaveLength(0)
      expect(state.insertedRow).toBeNull()
    })
  }

  it("refuses a customer, an affiliate and a vendor", async () => {
    for (const role of ["customer", "affiliate", "vendor"]) {
      signInAs(ADMIN, [role])

      await expect(runAuthCaptchaProbeAction()).resolves.toEqual({
        ok: false,
        error: "You do not have access to that.",
      })
    }
  })

  it("refuses an admin who has not passed the second factor", async () => {
    signInAs(ADMIN, ["admin"])
    state.mfaMessage = "Two-factor verification required."

    await expect(runAuthCaptchaProbeAction()).resolves.toEqual({
      ok: false,
      error: "Two-factor verification required.",
    })

    expect(state.insertedRow).toBeNull()
  })

  it("refuses the same accounts on the history read", async () => {
    signInAs(SUPPORT, ["support"])

    await expect(getAuthCaptchaProbeStateAction()).resolves.toEqual({
      ok: false,
      error: "You do not have access to that.",
    })
  })
})

describe("runAuthCaptchaProbeAction", () => {
  it("is limited to one run a minute, and denies when it cannot count", async () => {
    signInAs(ADMIN, ["admin"])

    await runAuthCaptchaProbeAction()

    expect(rateLimitCalls).toHaveLength(1)
    expect(rateLimitCalls[0]?.limit).toBe(1)
    expect(rateLimitCalls[0]?.windowSeconds).toBe(60)
    expect(rateLimitCalls[0]?.onError).toBe("deny")
    expect(rateLimitCalls[0]?.key).toContain(ADMIN)
  })

  it("refuses a second run inside the minute without touching the project", async () => {
    signInAs(ADMIN, ["admin"])
    state.allowed = false

    await expect(runAuthCaptchaProbeAction()).resolves.toEqual({
      ok: false,
      error: "Too many attempts. Please wait a few minutes and try again.",
    })

    expect(state.insertedRow).toBeNull()
  })

  it("reports enforced, and audits who, when and what", async () => {
    signInAs(ADMIN, ["admin"])

    await expect(runAuthCaptchaProbeAction()).resolves.toEqual({
      ok: true,
      run: { verdict: "enforced", reason: "captcha_failed", status: 400, ranAt: "2026-12-05T10:00:00.000Z" },
    })

    expect(state.insertedRow).toEqual({
      table: "audit_log",
      row: {
        actor_id: ADMIN,
        action: "ops.auth_captcha_probe",
        entity_type: "auth",
        entity_id: "captcha_probe",
        after: { verdict: "enforced", reason: "captcha_failed", status: 400 },
      },
    })
  })

  it("reports not enforced when the project ignores the token", async () => {
    signInAs(ADMIN, ["admin"])
    state.answer = { status: 400, body: { error_code: "invalid_credentials", msg: "Invalid login credentials" } }

    await expect(runAuthCaptchaProbeAction()).resolves.toEqual({
      ok: true,
      run: {
        verdict: "not_enforced",
        reason: "invalid_credentials",
        status: 400,
        ranAt: "2026-12-05T10:00:00.000Z",
      },
    })
  })

  it("records a run that could not check, and says why once", async () => {
    signInAs(ADMIN, ["admin"])
    state.networkFails = true

    const answer = await runAuthCaptchaProbeAction()

    expect(answer.ok && answer.run.verdict).toBe("could_not_check")
    expect(answer.ok && answer.run.reason).toBe("network")

    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledWith("auth_captcha_probe_inconclusive", {
      reason: "network",
      status: null,
    })
  })

  it("says not configured rather than guessing when the environment is missing", async () => {
    signInAs(ADMIN, ["admin"])
    state.envFails = true

    const answer = await runAuthCaptchaProbeAction()

    expect(answer.ok && answer.run.verdict).toBe("could_not_check")
    expect(answer.ok && answer.run.reason).toBe("not_configured")
  })

  it("still answers when the audit row could not be written", async () => {
    signInAs(ADMIN, ["admin"])
    state.insertError = { code: "42501" }

    const answer = await runAuthCaptchaProbeAction()

    expect(answer.ok && answer.run.verdict).toBe("enforced")
    expect(answer.ok && answer.run.ranAt).not.toBe("")
    expect(logger.error).toHaveBeenCalledWith("auth_captcha_probe_audit_failed", { reason: "42501" })
  })

  it("sends nothing sensitive to the logger or the audit row", async () => {
    signInAs(ADMIN, ["admin"])

    await runAuthCaptchaProbeAction()

    const logged = JSON.stringify([
      ...vi.mocked(logger.warn).mock.calls,
      ...vi.mocked(logger.error).mock.calls,
      ...vi.mocked(logger.info).mock.calls,
    ])
    const audited = JSON.stringify(state.insertedRow)

    for (const secret of [AUTH_CAPTCHA_PROBE_ADDRESS, "example.invalid", AUTH_CAPTCHA_PROBE_INVALID_TOKEN, ANON_KEY]) {
      expect(logged).not.toContain(secret)
      expect(audited).not.toContain(secret)
    }
  })
})

describe("getAuthCaptchaProbeStateAction", () => {
  it("reads the last run from the audit row", async () => {
    signInAs(ADMIN, ["admin"])
    state.lastRow = {
      created_at: "2026-12-05T09:30:00.000Z",
      after: { verdict: "not_enforced", reason: "invalid_credentials", status: 400 },
    }

    await expect(getAuthCaptchaProbeStateAction()).resolves.toEqual({
      ok: true,
      lastRun: {
        verdict: "not_enforced",
        reason: "invalid_credentials",
        status: 400,
        ranAt: "2026-12-05T09:30:00.000Z",
      },
    })
  })

  it("says there is no run yet when there is none", async () => {
    signInAs(ADMIN, ["admin"])

    await expect(getAuthCaptchaProbeStateAction()).resolves.toEqual({ ok: true, lastRun: null })
  })

  it("does not turn an unreadable row into a verdict", async () => {
    signInAs(ADMIN, ["admin"])
    state.lastRow = { created_at: "2026-12-05T09:30:00.000Z", after: { verdict: "fine" } }

    await expect(getAuthCaptchaProbeStateAction()).resolves.toEqual({ ok: true, lastRun: null })
  })

  it("reports a read failure instead of a chip that claims the setting is fine", async () => {
    signInAs(ADMIN, ["admin"])
    state.readError = { code: "42P01" }

    await expect(getAuthCaptchaProbeStateAction()).resolves.toEqual({
      ok: false,
      error: "Something went wrong. Please try again.",
    })
    expect(logger.error).toHaveBeenCalledWith("auth_captcha_probe_state_failed", { reason: "42P01" })
  })
})
