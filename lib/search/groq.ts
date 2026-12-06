import "server-only"

// The Groq transport, in one place.
//
// It is the pattern the owner already uses elsewhere: one function that posts to
// the OpenAI-compatible chat completions endpoint, a hard timeout, ONE retry for
// a 429 or a 5xx, and `fetch` and `sleep` injected so a test needs no network and
// no real waiting.
//
// Two rules hold it together:
//
//   * NOTHING IS LOGGED. Not the prompt, not the reply, not the sentence. The
//     caller logs a count, a latency and an outcome class, and that is all. What
//     somebody typed into the palette is theirs.
//   * A FAILURE IS AN ANSWER. Every way this can go wrong comes back as a reason
//     the caller can act on, never as an exception in the middle of a search.

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions"

/** Four seconds: long enough for a short JSON answer, short enough to wait for. */
export const GROQ_TIMEOUT_MS = 4_000

/**
 * The model this app asks for when GROQ_MODEL is not set.
 *
 * Checked against Groq's own model list on 6 December 2026, where it is listed
 * as a production model: https://console.groq.com/docs/models. The reply is
 * validated with Zod whatever the model is, so a change of model cannot produce
 * a filter the screen did not ask for.
 */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"

/** The wait before the single retry. */
export const GROQ_RETRY_DELAY_MS = 400

export interface GroqMessage {
  role: "system" | "user"
  content: string
}

export type GroqFailureReason = "timeout" | "rate_limited" | "server" | "http" | "malformed"

export type GroqOutcome =
  | { ok: true; content: string; attempts: number; latencyMs: number }
  | { ok: false; reason: GroqFailureReason; status: number | null; attempts: number; latencyMs: number }

export interface GroqOptions {
  apiKey: string
  model: string
  /** Injected so a test never touches the network. */
  fetchImpl?: typeof fetch
  /** Injected so a test never waits. */
  sleep?: (ms: number) => Promise<void>
  timeoutMs?: number
  retryDelayMs?: number
  /** A clock, so the latency in the answer is testable. */
  now?: () => number
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** One request, with its own deadline. */
async function attempt(
  options: GroqOptions,
  messages: readonly GroqMessage[],
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ status: number; body: unknown } | "timeout"> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined

  const deadline = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve("timeout")
    }, timeoutMs)
  })

  const request = (async (): Promise<{ status: number; body: unknown }> => {
    const response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: options.model,
        messages,
        temperature: 0,
        max_completion_tokens: 300,
        // JSON mode. The reply is still validated with Zod afterwards: a model
        // that answers valid JSON of the wrong shape is a failure, not a result.
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    })

    const body: unknown = await response.json().catch(() => null)

    return { status: response.status, body }
  })()

  try {
    return await Promise.race([request, deadline])
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  }
}

/** The text of the first choice, or null when the shape is not what we expect. */
function readContent(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null
  }

  const choices = (body as Record<string, unknown>).choices

  if (!Array.isArray(choices) || choices.length === 0) {
    return null
  }

  const first = choices[0]

  if (typeof first !== "object" || first === null) {
    return null
  }

  const message = (first as Record<string, unknown>).message

  if (typeof message !== "object" || message === null) {
    return null
  }

  const content = (message as Record<string, unknown>).content

  return typeof content === "string" && content.trim() !== "" ? content : null
}

/**
 * Ask Groq for a JSON answer.
 *
 * A 429 or a 5xx gets exactly one more try after a short wait. A timeout is not
 * retried: four seconds twice is eight, and the person is watching a palette.
 */
export async function groqJson(
  options: GroqOptions,
  messages: readonly GroqMessage[],
): Promise<GroqOutcome> {
  const fetchImpl = options.fetchImpl ?? fetch
  const sleep = options.sleep ?? defaultSleep
  const timeoutMs = options.timeoutMs ?? GROQ_TIMEOUT_MS
  const retryDelayMs = options.retryDelayMs ?? GROQ_RETRY_DELAY_MS
  const now = options.now ?? Date.now

  const started = now()
  let attempts = 0
  let lastStatus: number | null = null
  let lastReason: GroqFailureReason = "http"

  for (let index = 0; index < 2; index += 1) {
    attempts += 1

    let result: { status: number; body: unknown } | "timeout"

    try {
      result = await attempt(options, messages, fetchImpl, timeoutMs)
    } catch {
      // A rejected fetch is a transport failure, which is not worth a retry: the
      // next keystroke asks again anyway.
      return { ok: false, reason: "http", status: null, attempts, latencyMs: now() - started }
    }

    if (result === "timeout") {
      return { ok: false, reason: "timeout", status: null, attempts, latencyMs: now() - started }
    }

    lastStatus = result.status

    if (result.status === 200) {
      const content = readContent(result.body)

      if (content === null) {
        return { ok: false, reason: "malformed", status: 200, attempts, latencyMs: now() - started }
      }

      return { ok: true, content, attempts, latencyMs: now() - started }
    }

    const retryable = result.status === 429 || result.status >= 500

    lastReason = result.status === 429 ? "rate_limited" : result.status >= 500 ? "server" : "http"

    if (!retryable || index === 1) {
      break
    }

    await sleep(retryDelayMs)
  }

  return { ok: false, reason: lastReason, status: lastStatus, attempts, latencyMs: now() - started }
}
