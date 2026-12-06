import { describe, expect, it, vi } from "vitest"

// The CAPTCHA probe, on its own: what each answer from the Auth endpoint means,
// and what one attempt actually sends.
//
// The classification is the whole security claim of the card, so every shape
// Supabase can answer with is a row in the table below, including the shapes that
// say nothing about the project's setting. Only two of them are a verdict.

import {
  AUTH_CAPTCHA_PROBE_ADDRESS,
  AUTH_CAPTCHA_PROBE_INVALID_TOKEN,
  AUTH_CAPTCHA_PROBE_PATH,
  AUTH_CAPTCHA_PROBE_TIMEOUT_MS,
  classifyCaptchaProbeAnswer,
  parseCaptchaProbeAuditRow,
  probeAuthCaptcha,
  type AuthCaptchaProbeDeps,
} from "./auth-captcha-probe"

const URL_BASE = "https://project-ref.supabase.co"
const ANON_KEY = "anon-key-not-a-secret-but-never-logged"

function deps(overrides: Partial<AuthCaptchaProbeDeps> = {}): AuthCaptchaProbeDeps {
  return {
    supabaseUrl: URL_BASE,
    anonKey: ANON_KEY,
    fetch: (async () =>
      new Response(JSON.stringify({ error_code: "captcha_failed", msg: "captcha protection: request disallowed" }), {
        status: 400,
      })) as typeof fetch,
    ...overrides,
  }
}

function answer(body: unknown, status: number): typeof fetch {
  return (async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as typeof fetch
}

describe("classifyCaptchaProbeAnswer", () => {
  const table: {
    what: string
    status: number
    body: unknown
    verdict: string
    reason: string
  }[] = [
    {
      what: "the documented captcha refusal",
      status: 400,
      body: { code: 400, error_code: "captcha_failed", msg: "captcha protection: request disallowed (invalid-input-response)" },
      verdict: "enforced",
      reason: "captcha_failed",
    },
    {
      what: "the documented captcha refusal with no msg",
      status: 400,
      body: { error_code: "captcha_failed" },
      verdict: "enforced",
      reason: "captcha_failed",
    },
    {
      what: "a captcha refusal served with a different status",
      status: 403,
      body: { error_code: "captcha_failed" },
      verdict: "enforced",
      reason: "captcha_failed",
    },
    {
      what: "the documented wrong-password answer",
      status: 400,
      body: { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" },
      verdict: "not_enforced",
      reason: "invalid_credentials",
    },
    {
      what: "a rate limit from Supabase",
      status: 429,
      body: { error_code: "over_request_rate_limit", msg: "Request rate limit reached" },
      verdict: "could_not_check",
      reason: "rate_limited",
    },
    {
      what: "a rate limit with no body at all",
      status: 429,
      body: null,
      verdict: "could_not_check",
      reason: "rate_limited",
    },
    {
      what: "a 500",
      status: 500,
      body: { msg: "Database error querying schema" },
      verdict: "could_not_check",
      reason: "server_error",
    },
    {
      what: "a 503 with an HTML error page",
      status: 503,
      body: "<html>Service Unavailable</html>",
      verdict: "could_not_check",
      reason: "server_error",
    },
    {
      what: "a refused anon key",
      status: 401,
      body: { error_code: "invalid_api_key", msg: "Invalid API key" },
      verdict: "could_not_check",
      reason: "unauthorized",
    },
    {
      what: "a forbidden project",
      status: 403,
      body: null,
      verdict: "could_not_check",
      reason: "unauthorized",
    },
    {
      what: "an address the project will not accept",
      status: 400,
      body: { error_code: "email_address_invalid", msg: "Email address is invalid" },
      verdict: "could_not_check",
      reason: "unexpected_response",
    },
    {
      what: "a validation failure",
      status: 422,
      body: { error_code: "validation_failed", msg: "missing email or phone" },
      verdict: "could_not_check",
      reason: "unexpected_response",
    },
    {
      what: "a 200, which would mean a session was issued",
      status: 200,
      body: { access_token: "never", token_type: "bearer" },
      verdict: "could_not_check",
      reason: "unexpected_response",
    },
    {
      what: "a 400 with no error code",
      status: 400,
      body: { msg: "something else entirely" },
      verdict: "could_not_check",
      reason: "unexpected_response",
    },
    {
      what: "a 400 with no body at all",
      status: 400,
      body: null,
      verdict: "could_not_check",
      reason: "unexpected_response",
    },
    {
      what: "an array body",
      status: 200,
      body: [],
      verdict: "could_not_check",
      reason: "unexpected_response",
    },
    {
      what: "a 302",
      status: 302,
      body: null,
      verdict: "could_not_check",
      reason: "unexpected_response",
    },
  ]

  for (const row of table) {
    it(`reads ${row.what} as ${row.verdict}`, () => {
      expect(classifyCaptchaProbeAnswer(row.status, row.body)).toEqual({
        verdict: row.verdict,
        reason: row.reason,
        status: row.status,
      })
    })
  }

  it("never calls an unknown answer a pass", () => {
    // Every status that is not one of the two documented refusals must land on
    // could_not_check, because "the token was ignored" is a claim about the
    // project that an unrecognised answer cannot support.
    for (const status of [200, 201, 204, 301, 400, 402, 404, 405, 409, 418, 422, 500, 502]) {
      const verdict = classifyCaptchaProbeAnswer(status, { msg: "unknown" }).verdict

      expect(verdict).toBe("could_not_check")
    }
  })
})

describe("probeAuthCaptcha", () => {
  it("posts one password sign-in to the documented endpoint", async () => {
    const calls: { url: string; init: RequestInit }[] = []

    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} })

      return new Response(JSON.stringify({ error_code: "captcha_failed" }), { status: 400 })
    }) as typeof fetch

    await probeAuthCaptcha(deps({ fetch: fakeFetch }))

    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(`${URL_BASE}${AUTH_CAPTCHA_PROBE_PATH}`)
    expect(calls[0]?.init.method).toBe("POST")

    const headers = calls[0]?.init.headers as Record<string, string>

    expect(headers.apikey).toBe(ANON_KEY)
    // An Authorization header is read as an admin credential, and Supabase skips
    // the captcha check for those: sending one would make the probe lie.
    expect(headers.Authorization).toBeUndefined()
  })

  it("sends the reserved address, a throwaway password and the invalid token", async () => {
    const calls: RequestInit[] = []

    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init ?? {})

      return new Response(JSON.stringify({ error_code: "captcha_failed" }), { status: 400 })
    }) as typeof fetch

    await probeAuthCaptcha(deps({ fetch: fakeFetch }))

    const body: unknown = JSON.parse(String(calls[0]?.body))

    expect(body).toMatchObject({
      email: AUTH_CAPTCHA_PROBE_ADDRESS,
      gotrue_meta_security: { captcha_token: AUTH_CAPTCHA_PROBE_INVALID_TOKEN },
    })
    expect(AUTH_CAPTCHA_PROBE_ADDRESS.endsWith("@example.invalid")).toBe(true)

    const password = (body as { password: string }).password

    expect(password.length).toBeGreaterThan(20)
    expect(password).not.toBe(AUTH_CAPTCHA_PROBE_INVALID_TOKEN)
  })

  it("uses a different password on every attempt", async () => {
    const passwords: string[] = []

    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body: unknown = JSON.parse(String(init?.body))
      passwords.push((body as { password: string }).password)

      return new Response(JSON.stringify({ error_code: "captcha_failed" }), { status: 400 })
    }) as typeof fetch

    await probeAuthCaptcha(deps({ fetch: fakeFetch }))
    await probeAuthCaptcha(deps({ fetch: fakeFetch }))

    expect(passwords).toHaveLength(2)
    expect(passwords[0]).not.toBe(passwords[1])
  })

  it("reports enforced when the project refuses the token", async () => {
    await expect(probeAuthCaptcha(deps())).resolves.toEqual({
      verdict: "enforced",
      reason: "captcha_failed",
      status: 400,
    })
  })

  it("reports not enforced when the project reaches the password check", async () => {
    const fakeFetch = answer({ error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400)

    await expect(probeAuthCaptcha(deps({ fetch: fakeFetch }))).resolves.toEqual({
      verdict: "not_enforced",
      reason: "invalid_credentials",
      status: 400,
    })
  })

  it("gives up after five seconds and says so", async () => {
    expect(AUTH_CAPTCHA_PROBE_TIMEOUT_MS).toBe(5_000)

    const hanging = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"))
        })
      })) as typeof fetch

    const started = Date.now()

    await expect(probeAuthCaptcha(deps({ fetch: hanging, timeoutMs: 20 }))).resolves.toEqual({
      verdict: "could_not_check",
      reason: "timeout",
      status: null,
    })

    expect(Date.now() - started).toBeLessThan(2_000)
  })

  it("reads an answer that is not JSON as an answer it cannot read", async () => {
    const fakeFetch = answer("<html>Bad Request</html>", 400)

    await expect(probeAuthCaptcha(deps({ fetch: fakeFetch }))).resolves.toEqual({
      verdict: "could_not_check",
      reason: "unexpected_response",
      status: 400,
    })
  })

  it("does not retry: a failed attempt is one attempt", async () => {
    const fakeFetch = vi.fn(async () => {
      throw new TypeError("fetch failed")
    }) as unknown as typeof fetch

    await expect(probeAuthCaptcha(deps({ fetch: fakeFetch }))).resolves.toEqual({
      verdict: "could_not_check",
      reason: "network",
      status: null,
    })

    expect(fakeFetch).toHaveBeenCalledTimes(1)
  })

  it("refuses to guess when the project is not configured", async () => {
    const never = vi.fn() as unknown as typeof fetch

    await expect(probeAuthCaptcha(deps({ supabaseUrl: "  ", fetch: never }))).resolves.toEqual({
      verdict: "could_not_check",
      reason: "not_configured",
      status: null,
    })

    await expect(probeAuthCaptcha(deps({ anonKey: " ", fetch: never }))).resolves.toEqual({
      verdict: "could_not_check",
      reason: "not_configured",
      status: null,
    })

    await expect(
      probeAuthCaptcha(deps({ supabaseUrl: "project-ref.supabase.co", fetch: never })),
    ).resolves.toEqual({ verdict: "could_not_check", reason: "not_configured", status: null })

    expect(never).not.toHaveBeenCalled()
  })

  it("tolerates a trailing slash on the project URL", async () => {
    const calls: string[] = []

    const fakeFetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input))

      return new Response(JSON.stringify({ error_code: "captcha_failed" }), { status: 400 })
    }) as typeof fetch

    await probeAuthCaptcha(deps({ supabaseUrl: `${URL_BASE}/`, fetch: fakeFetch }))

    expect(calls[0]).toBe(`${URL_BASE}${AUTH_CAPTCHA_PROBE_PATH}`)
  })

  it("returns no address, no password and no token", async () => {
    const result = await probeAuthCaptcha(deps())

    expect(JSON.stringify(result)).not.toContain("example.invalid")
    expect(JSON.stringify(result)).not.toContain(AUTH_CAPTCHA_PROBE_INVALID_TOKEN)
    expect(JSON.stringify(result)).not.toContain(ANON_KEY)
    expect(Object.keys(result).sort()).toEqual(["reason", "status", "verdict"])
  })
})

describe("parseCaptchaProbeAuditRow", () => {
  it("reads a row this app wrote", () => {
    const row = {
      created_at: "2026-12-05T10:00:00.000Z",
      after: { verdict: "not_enforced", reason: "invalid_credentials", status: 400 },
    }

    expect(parseCaptchaProbeAuditRow(row)).toEqual({
      verdict: "not_enforced",
      reason: "invalid_credentials",
      status: 400,
      ranAt: "2026-12-05T10:00:00.000Z",
    })
  })

  it("reads a run that could not be checked, with no status", () => {
    const row = {
      created_at: "2026-12-05T10:00:00.000Z",
      after: { verdict: "could_not_check", reason: "timeout", status: null },
    }

    expect(parseCaptchaProbeAuditRow(row)?.reason).toBe("timeout")
    expect(parseCaptchaProbeAuditRow(row)?.status).toBeNull()
  })

  it("returns nothing for a row it cannot read", () => {
    const cases: unknown[] = [
      null,
      undefined,
      "a string",
      [],
      {},
      { created_at: "2026-12-05T10:00:00.000Z" },
      { created_at: 5, after: { verdict: "enforced", reason: "captcha_failed" } },
      { created_at: "2026-12-05T10:00:00.000Z", after: { verdict: "fine", reason: "captcha_failed" } },
      { created_at: "2026-12-05T10:00:00.000Z", after: { verdict: "enforced", reason: "because" } },
      { created_at: "2026-12-05T10:00:00.000Z", after: { verdict: "enforced" } },
    ]

    for (const row of cases) {
      expect(parseCaptchaProbeAuditRow(row)).toBeNull()
    }
  })
})
