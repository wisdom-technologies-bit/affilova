import { describe, expect, it, vi } from "vitest"

import { DEFAULT_GROQ_MODEL, GROQ_TIMEOUT_MS, groqJson } from "./groq"

// The Groq transport.
//
// No network, no waiting: `fetch` and `sleep` are injected, so every failure mode
// is a case here rather than something discovered in production. The retry rule is
// the important one: one more try for a 429 or a 5xx, never for a timeout, because
// a person is watching a palette.

const MESSAGES = [
  { role: "system" as const, content: "system prompt" },
  { role: "user" as const, content: "<sentence>\nlagos guide\n</sentence>" },
]

function jsonResponse(status: number, body: unknown): Response {
  return {
    status,
    json: async () => body,
  } as unknown as Response
}

function answer(content: string): unknown {
  return { choices: [{ message: { role: "assistant", content } }] }
}

describe("groqJson", () => {
  it("returns the content of a 200 answer, and asks for JSON mode with the configured model", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, answer('{"q":"lagos"}')))
    const outcome = await groqJson(
      { apiKey: "key", model: "a-model", fetchImpl: fetchImpl as unknown as typeof fetch },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: true, content: '{"q":"lagos"}', attempts: 1 })

    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as Record<string, unknown>

    expect(body.model).toBe("a-model")
    expect(body.response_format).toEqual({ type: "json_object" })
    expect(body.temperature).toBe(0)
  })

  it("posts to the OpenAI-compatible endpoint with the key in the header, and nothing in the URL", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, answer("{}")))

    await groqJson({ apiKey: "secret-key", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch }, MESSAGES)

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]

    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions")
    expect(url).not.toContain("secret-key")
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret-key")
  })

  it("retries a 429 once, after a wait, and succeeds", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, { error: "rate" }))
      .mockResolvedValueOnce(jsonResponse(200, answer("{}")))
    const sleep = vi.fn(async () => undefined)

    const outcome = await groqJson(
      { apiKey: "k", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch, sleep },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: true, attempts: 2 })
    expect(sleep).toHaveBeenCalledTimes(1)
  })

  it("gives up after one retry when the rate limit holds", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(429, {}))
    const sleep = vi.fn(async () => undefined)

    const outcome = await groqJson(
      { apiKey: "k", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch, sleep },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: false, reason: "rate_limited", attempts: 2, status: 429 })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it("retries a 500 once and reports a server failure", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(503, {}))
    const sleep = vi.fn(async () => undefined)

    const outcome = await groqJson(
      { apiKey: "k", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch, sleep },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: false, reason: "server", attempts: 2 })
  })

  it("does not retry a 400: a bad request stays bad", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(400, {}))
    const sleep = vi.fn(async () => undefined)

    const outcome = await groqJson(
      { apiKey: "k", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch, sleep },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: false, reason: "http", attempts: 1 })
    expect(sleep).not.toHaveBeenCalled()
  })

  it("does not retry a timeout: four seconds twice is eight", async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")))
        }),
    )

    const outcome = await groqJson(
      { apiKey: "k", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 5 },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: false, reason: "timeout", attempts: 1 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("reports a malformed answer: a 200 with no content is not a result", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { choices: [] }))

    const outcome = await groqJson(
      { apiKey: "k", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: false, reason: "malformed" })
  })

  it("reports a transport failure as an http failure rather than throwing", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNRESET")
    })

    const outcome = await groqJson(
      { apiKey: "k", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch },
      MESSAGES,
    )

    expect(outcome).toMatchObject({ ok: false, reason: "http", status: null })
  })

  it("never returns the key or the prompt, so nothing upstream can log them by accident", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, answer('{"q":"lagos"}')))

    const outcome = await groqJson(
      { apiKey: "gsk_this_is_the_secret", model: "m", fetchImpl: fetchImpl as unknown as typeof fetch },
      MESSAGES,
    )

    const serialised = JSON.stringify(outcome)

    expect(serialised).not.toContain("system prompt")
    expect(serialised).not.toContain("gsk_this_is_the_secret")
    expect(serialised).not.toContain("lagos guide")
  })

  it("has a four second default timeout and a named default model", () => {
    expect(GROQ_TIMEOUT_MS).toBe(4_000)
    expect(DEFAULT_GROQ_MODEL).toBe("openai/gpt-oss-20b")
  })
})
