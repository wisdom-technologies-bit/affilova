import { beforeEach, describe, expect, it, vi } from "vitest"

// The palette's two actions, at their boundary.
//
// The order every action in this product follows is authenticate, authorise,
// validate, act, and these cases check that order holds here:
//
//   * no session means no search, and the actor id always comes from the session;
//   * a query that is too short or too long is refused before anything is asked;
//   * a person who has used up their searches is told so, and the AI row has its
//     own much smaller budget;
//   * with no Groq key the AI answer is a fallback and nothing else changes.

const session = vi.hoisted(() => ({
  user: { id: "11111111-1111-1111-1111-111111111111" } as { id: string } | null,
  roles: ["vendor"] as string[],
}))

vi.mock("@/lib/identity/session", () => ({
  getAuthUser: async () => session.user,
  getUserRoles: async () => session.roles,
}))

const limit = vi.hoisted(() => vi.fn(async () => ({ allowed: true, remaining: 59, resetAt: new Date() })))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: limit,
  rateLimitKey: (parts: string[]) => parts.join(":"),
}))

const runSources = vi.hoisted(() =>
  vi.fn(async (): Promise<SearchResponse> => ({ groups: [], skipped: [] })),
)

vi.mock("./queries", () => ({
  runSources,
}))

const groqJson = vi.hoisted(() => vi.fn())

vi.mock("./groq", () => ({
  DEFAULT_GROQ_MODEL: "openai/gpt-oss-20b",
  groqJson,
}))

const env = vi.hoisted(() => ({ GROQ_API_KEY: undefined as string | undefined, GROQ_MODEL: undefined as string | undefined }))

vi.mock("@/lib/env", () => ({
  getServerEnv: () => env,
}))

const info = vi.hoisted(() => vi.fn())

vi.mock("@/lib/logger", () => ({
  logger: { info, warn: vi.fn(), error: vi.fn() },
}))

import type { SearchResponse } from "./types"

import { aiSearchAvailableAction, interpretSearchAction, searchAction } from "./actions"

beforeEach(() => {
  session.user = { id: "11111111-1111-1111-1111-111111111111" }
  session.roles = ["vendor"]
  env.GROQ_API_KEY = undefined
  env.GROQ_MODEL = undefined
  limit.mockClear()
  limit.mockResolvedValue({ allowed: true, remaining: 59, resetAt: new Date() })
  runSources.mockClear()
  groqJson.mockReset()
  info.mockClear()
})

describe("searchAction", () => {
  it("refuses a caller with no session, without asking the database", async () => {
    session.user = null

    const result = await searchAction({ query: "lagos" })

    expect(result).toEqual({ ok: false, error: "Sign in again to search." })
    expect(runSources).not.toHaveBeenCalled()
  })

  it("takes the actor from the session", async () => {
    await searchAction({ query: "lagos" })

    expect(runSources).toHaveBeenCalledWith(
      { actorId: "11111111-1111-1111-1111-111111111111", roles: ["vendor"] },
      "lagos",
    )
  })

  it("refuses an input that tries to name the actor itself", async () => {
    // The input is strict: a client cannot send an id, so there is no id for the
    // server to trust by mistake.
    expect(await searchAction({ query: "lagos", actorId: "somebody-else" })).toEqual({
      ok: false,
      error: "That search could not be read.",
    })
    expect(runSources).not.toHaveBeenCalled()
  })

  it("refuses a query shorter than two characters or longer than 64", async () => {
    expect(await searchAction({ query: "a" })).toEqual({ ok: false, error: "That search could not be read." })
    expect(await searchAction({ query: "a".repeat(65) })).toEqual({
      ok: false,
      error: "That search could not be read.",
    })
    expect(runSources).not.toHaveBeenCalled()
  })

  it("trims the query before it is measured, so two real characters pass", async () => {
    await searchAction({ query: "  la  " })

    expect(runSources).toHaveBeenCalledWith(expect.anything(), "la")
  })

  it("refuses an input that is not an object with a query", async () => {
    for (const input of [null, "lagos", 42, {}, { query: 42 }]) {
      expect(await searchAction(input)).toEqual({ ok: false, error: "That search could not be read." })
    }
  })

  it("says so when the person has used up their searches", async () => {
    limit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: new Date() })

    expect(await searchAction({ query: "lagos" })).toEqual({
      ok: false,
      error: "Too many searches. Try again in a moment.",
    })
    expect(runSources).not.toHaveBeenCalled()
  })

  it("allows the search when the limiter itself throws", async () => {
    limit.mockRejectedValue(new Error("limiter down"))

    // A limiter outage must not take search away from everybody: this is a read.
    expect(await searchAction({ query: "lagos" })).toEqual({ ok: true, data: { groups: [], skipped: [] } })
  })

  it("returns the groups on the happy path", async () => {
    runSources.mockResolvedValue({
      groups: [{ source: "my_products", label: "My products", results: [] }],
      skipped: ["my_sales"],
    })

    const result = await searchAction({ query: "lagos" })

    expect(result).toEqual({
      ok: true,
      data: { groups: [{ source: "my_products", label: "My products", results: [] }], skipped: ["my_sales"] },
    })
  })
})

describe("aiSearchAvailableAction", () => {
  it("is false without a key", async () => {
    expect(await aiSearchAvailableAction()).toBe(false)
  })

  it("is true with a key", async () => {
    env.GROQ_API_KEY = "gsk_key"

    expect(await aiSearchAvailableAction()).toBe(true)
  })
})

describe("interpretSearchAction", () => {
  const SENTENCE = "ebooks with commission over thirty percent"

  it("refuses a caller with no session", async () => {
    session.user = null

    expect(await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })).toEqual({
      ok: false,
      error: "Sign in again to search.",
      fallback: false,
    })
  })

  it("falls back when there is no key, and never calls the model", async () => {
    const result = await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })

    expect(result).toEqual({
      ok: false,
      error: "I could not turn that into filters, so I searched for it instead",
      fallback: true,
    })
    expect(groqJson).not.toHaveBeenCalled()
  })

  it("falls back for a query that is a search term, not a sentence", async () => {
    env.GROQ_API_KEY = "gsk_key"

    const result = await interpretSearchAction({ query: "lagos guide", screen: "affiliate.marketplace" })

    expect(result).toMatchObject({ ok: false, fallback: true })
    expect(groqJson).not.toHaveBeenCalled()
  })

  it("refuses a screen that is not registered", async () => {
    env.GROQ_API_KEY = "gsk_key"

    const result = await interpretSearchAction({ query: SENTENCE, screen: "account.anything" })

    expect(result).toEqual({ ok: false, error: "That search could not be read.", fallback: false })
  })

  it("returns the filters and the screen's path when the model answers well", async () => {
    env.GROQ_API_KEY = "gsk_key"
    groqJson.mockResolvedValue({ ok: true, content: '{"min":3000}', attempts: 1, latencyMs: 120 })

    const result = await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })

    expect(result).toEqual({
      ok: true,
      screen: "affiliate.marketplace",
      path: "/marketplace",
      interpretation: {
        params: { min: "3000" },
        chips: [{ key: "min", label: "Commission at least 30%" }],
      },
    })
  })

  it("passes the configured model, and the default when none is set", async () => {
    env.GROQ_API_KEY = "gsk_key"
    groqJson.mockResolvedValue({ ok: true, content: '{"q":"ebooks"}', attempts: 1, latencyMs: 90 })

    await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })

    expect(groqJson.mock.calls[0]?.[0]).toMatchObject({ apiKey: "gsk_key", model: "openai/gpt-oss-20b" })

    env.GROQ_MODEL = "another-model"
    await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })

    expect(groqJson.mock.calls[1]?.[0]).toMatchObject({ model: "another-model" })
  })

  it("falls back when the model fails, whatever the reason", async () => {
    env.GROQ_API_KEY = "gsk_key"
    groqJson.mockResolvedValue({ ok: false, reason: "timeout", status: null, attempts: 1, latencyMs: 4_000 })

    expect(await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })).toMatchObject({
      ok: false,
      fallback: true,
    })
  })

  it("falls back when the model answers JSON the screen cannot use", async () => {
    env.GROQ_API_KEY = "gsk_key"
    groqJson.mockResolvedValue({ ok: true, content: '{"min":9000}', attempts: 1, latencyMs: 100 })

    expect(await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })).toMatchObject({
      ok: false,
      fallback: true,
    })
  })

  it("logs the outcome, the latency and the screen, but never the sentence", async () => {
    env.GROQ_API_KEY = "gsk_key"
    groqJson.mockResolvedValue({ ok: true, content: '{"q":"ebooks"}', attempts: 1, latencyMs: 111 })

    await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })

    expect(info).toHaveBeenCalledWith("search_ai", {
      outcome: "ok",
      latencyMs: 111,
      attempts: 1,
      screen: "affiliate.marketplace",
    })

    for (const call of info.mock.calls) {
      expect(JSON.stringify(call)).not.toContain("commission")
      expect(JSON.stringify(call)).not.toContain("gsk_key")
    }
  })

  it("has its own budget, separate from the search one", async () => {
    env.GROQ_API_KEY = "gsk_key"
    groqJson.mockResolvedValue({ ok: true, content: '{"q":"ebooks"}', attempts: 1, latencyMs: 80 })

    await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })

    expect(limit).toHaveBeenCalledWith(expect.objectContaining({ key: "search-ai:11111111-1111-1111-1111-111111111111" }))
  })

  it("says so plainly when the AI budget is used up, and does not call the model", async () => {
    env.GROQ_API_KEY = "gsk_key"
    limit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: new Date() })

    const result = await interpretSearchAction({ query: SENTENCE, screen: "affiliate.marketplace" })

    expect(result).toMatchObject({ ok: false, fallback: false })
    expect(groqJson).not.toHaveBeenCalled()
  })
})
