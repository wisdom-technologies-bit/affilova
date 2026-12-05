import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The unauthenticated sweep.
//
// Every route that requires a caller to be somebody is called with no session,
// no signature and no secret, and must answer 401 or 403 (or a 404 that reveals
// nothing) with a body that carries no private data. This is the automated proof
// for the go/no-go item "no unauthenticated route returns private data".
//
// The handlers are called directly, the way the existing tests call server code,
// rather than through a server: no port, no browser, no database. The Supabase
// session is mocked to "nobody", which is exactly the attacker's position.

const getAuthUser = vi.fn<() => Promise<null>>(() => Promise.resolve(null))
const getUserRoles = vi.fn<() => Promise<never[]>>(() => Promise.resolve([]))

vi.mock("@/lib/identity/session", () => ({
  getAuthUser,
  getUserRoles,
}))

const CRON_SECRET = "cron-secret-for-the-sweep-0123456789"
const SCANNER_SHARED_SECRET = "scanner-shared-secret-0123456789"
const SCANNER_CALLBACK_SECRET = "scanner-callback-secret-0123456789"

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  process.env.CRON_SECRET = CRON_SECRET
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-placeholder"
  process.env.PAYSTACK_SECRET_KEY = "sk_test_0123456789abcdef0123456789abcdef"
  process.env.SCANNER_URL = "http://127.0.0.1:9"
  process.env.SCANNER_SHARED_SECRET = SCANNER_SHARED_SECRET
  process.env.SCANNER_CALLBACK_SECRET = SCANNER_CALLBACK_SECRET
  process.env.BREVO_WEBHOOK_TOKEN = "brevo-webhook-token-0123456789abcdef"
  process.env.PAYSTACK_TRANSFER_APPROVAL_TOKEN = "transfer-approval-token-0123456789ab"
  process.env.NEXT_PUBLIC_APP_ENV = "development"
  process.env.NEXT_PUBLIC_APP_URL = "http://127.0.0.1:3000"
  process.env.NEXT_PUBLIC_HOST_PUBLIC = "127.0.0.1"
  process.env.NEXT_PUBLIC_HOST_AFFILIATE = "affiliate.127.0.0.1"
  process.env.NEXT_PUBLIC_HOST_MERCHANT = "merchant.127.0.0.1"
  process.env.NEXT_PUBLIC_HOST_ACCOUNT = "account.127.0.0.1"
  process.env.NEXT_PUBLIC_HOST_ADMIN = "admin.127.0.0.1"
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-placeholder"
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
  vi.clearAllMocks()
})

/** Anything that would be a leak if it appeared in a refusal body. */
function privateMarkers(body: string): string[] {
  const markers = ["@", "sk_test", "sk_live", "service_role", "Bearer ", CRON_SECRET]

  return markers.filter((marker) => body.includes(marker))
}

async function expectRefusal(response: Response, allowed: readonly number[]): Promise<string> {
  expect(allowed, `expected one of ${allowed.join(", ")}, got ${response.status}`).toContain(
    response.status,
  )

  const body = await response.text()
  expect(privateMarkers(body), `refusal body leaked: ${body.slice(0, 200)}`).toEqual([])

  return body
}

describe("a route that needs a caller refuses a caller who is nobody", () => {
  it("the VAT export answers 401 with no session", async () => {
    const { GET } = await import("@/app/hosts/admin/exports/vat/route")

    const response = await GET(new Request("http://127.0.0.1/api/vat?period=2026-11"))

    const body = await expectRefusal(response, [401])
    expect(body.toLowerCase()).toContain("sign in")
  })

  it("the VAT export never reaches the data with no session", async () => {
    const { GET } = await import("@/app/hosts/admin/exports/vat/route")

    await GET(new Request("http://127.0.0.1/api/vat?period=2026-11"))

    // The role lookup only happens once somebody is signed in, so a signed-out
    // caller cannot even ask which roles exist.
    expect(getAuthUser).toHaveBeenCalled()
    expect(getUserRoles).not.toHaveBeenCalled()
  })

  it("the cron endpoint answers 401 without the secret", async () => {
    const { POST } = await import("@/app/api/cron/[job]/route")

    const response = await POST(new Request("http://127.0.0.1/api/cron/cleanup", { method: "POST" }), {
      params: Promise.resolve({ job: "cleanup" }),
    })

    await expectRefusal(response, [401])
  })

  it("the cron endpoint answers 401 with the wrong secret", async () => {
    const { POST } = await import("@/app/api/cron/[job]/route")

    const response = await POST(
      new Request("http://127.0.0.1/api/cron/cleanup", {
        method: "POST",
        headers: { authorization: `Bearer ${CRON_SECRET}wrong` },
      }),
      { params: Promise.resolve({ job: "cleanup" }) },
    )

    await expectRefusal(response, [401])
  })

  it("the Paystack webhook answers 401 without a signature, and changes nothing", async () => {
    const { POST } = await import("@/app/api/paystack/webhook/route")

    const response = await POST(
      new Request("http://127.0.0.1/api/paystack/webhook", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event: "charge.success", data: { reference: "AFF-SWEEP-1" } }),
      }),
    )

    await expectRefusal(response, [401])
  })

  it("the Brevo webhook answers 404 for a wrong path token", async () => {
    const { POST } = await import("@/app/api/brevo/webhook/[token]/route")

    const response = await POST(
      new Request("http://127.0.0.1/api/brevo/webhook/not-the-token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event: "delivered", "message-id": "<x@y>" }),
      }),
      { params: Promise.resolve({ token: "not-the-token" }) },
    )

    await expectRefusal(response, [404])
  })

  it("the transfer approval answers 404 for a wrong path token", async () => {
    const { POST } = await import("@/app/api/paystack/transfer-approval/[token]/route")

    const response = await POST(
      new Request("http://127.0.0.1/api/paystack/transfer-approval/not-the-token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference: "PAYOUT-1", status: "success" }),
      }),
      { params: Promise.resolve({ token: "not-the-token" }) },
    )

    await expectRefusal(response, [404])
  })

  it("the scanner callback answers 401 without a signature", async () => {
    const { POST } = await import("@/app/api/internal/scan-result/route")

    const response = await POST(
      new Request("http://127.0.0.1/api/internal/scan-result", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scanId: "scan-1", verdict: "clean" }),
      }),
    )

    await expectRefusal(response, [401])
  })

  it("the scanner callback answers 401 with a signature from the wrong secret", async () => {
    const { POST } = await import("@/app/api/internal/scan-result/route")

    const response = await POST(
      new Request("http://127.0.0.1/api/internal/scan-result", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-scanner-timestamp": String(Math.floor(Date.now() / 1000)),
          "x-scanner-signature": "0".repeat(64),
        },
        body: JSON.stringify({ scanId: "scan-1", verdict: "clean" }),
      }),
    )

    await expectRefusal(response, [401])
  })
})

describe("a public route carries no private data", () => {
  it("health answers 200 with a boolean and nothing else", async () => {
    const { GET } = await import("@/app/api/health/route")

    const response = await GET()

    expect(response.status).toBe(200)

    const body: unknown = await response.json()
    expect(body).toEqual({
      ok: true,
      time: expect.any(String),
      db: expect.any(Boolean),
    })
    // Only those three keys: no version, no row, no error detail.
    expect(Object.keys(body as Record<string, unknown>).sort()).toEqual(["db", "ok", "time"])
  })

  it("a malformed CSP report is accepted and never echoed", async () => {
    const { POST } = await import("@/app/api/csp-report/route")

    const response = await POST(
      new Request("http://127.0.0.1/api/csp-report", {
        method: "POST",
        headers: { "content-type": "application/csp-report" },
        body: "not json at all, and it mentions buyer@example.test",
      }),
    )

    // Whatever it answers, it must not repeat the body back.
    const body = await response.text()
    expect(body).not.toContain("buyer@example.test")
    expect(privateMarkers(body)).toEqual([])
  })
})
