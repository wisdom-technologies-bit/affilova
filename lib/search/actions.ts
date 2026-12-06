"use server"

import { z } from "zod"

import { getServerEnv } from "@/lib/env"
import { getAuthUser, getUserRoles } from "@/lib/identity/session"
import { logger } from "@/lib/logger"
import { rateLimit, rateLimitKey } from "@/lib/rate-limit"

import { DEFAULT_GROQ_MODEL, groqJson } from "./groq"
import {
  FALLBACK_MESSAGE,
  buildMessages,
  lagosToday,
  looksLikeSentence,
  readInterpretation,
  readSentence,
  screenFor,
  type Interpretation,
  type NlScreenKey,
} from "./nl2filter"
import { runSources } from "./queries"
import type { SearchResponse } from "./types"

// The palette's two server actions.
//
// Both follow the product's order: authenticate, authorise, validate with Zod,
// act. Neither audits anything per keystroke: what somebody types into a search
// box is not a business event, and a search log would be a surveillance table.
//
//   * searchAction fans out to the actor's own sources. The actor comes from the
//     session, so the browser has no id to send and nothing to get wrong.
//   * interpretSearchAction turns a sentence into filters for ONE screen. It is
//     behind the Groq key: with no key it answers "unavailable" and the palette
//     simply does not draw the row.

const UNAUTHENTICATED = "Sign in again to search."
const INVALID = "That search could not be read."
const LIMITED = "Too many searches. Try again in a moment."
const GENERIC = "Search is unavailable right now."

// Generous: a person types, and the client debounces and cancels. Sixty a minute
// is one a second, which is more than a fast typist asks for.
const SEARCH_BUDGET = { limit: 60, windowSeconds: 60 } as const

// The AI row is much more expensive than a database read: twenty an hour is
// enough to try an idea out, and cheap enough to leave on.
const AI_BUDGET = { limit: 20, windowSeconds: 3_600 } as const

/**
 * Ask the limiter, and treat its own failure as permission.
 *
 * The limiter already has an `onError: "allow"` policy for a database hiccup,
 * but a limiter that throws for any other reason must not take search away from
 * everybody either. Failing open is the right way round for a read.
 */
async function allowed(key: string, budget: { limit: number; windowSeconds: number }): Promise<boolean> {
  try {
    const result = await rateLimit({
      key,
      limit: budget.limit,
      windowSeconds: budget.windowSeconds,
      onError: "allow",
    })

    return result.allowed
  } catch {
    return true
  }
}

export type SearchActionResult =
  | { ok: true; data: SearchResponse }
  | { ok: false; error: string }

export type InterpretResult =
  | { ok: true; screen: NlScreenKey; path: string; interpretation: Interpretation }
  | { ok: false; error: string; fallback: boolean }

const searchSchema = z
  .object({
    // Trimmed first, so " ab " is two characters of real query, not four.
    query: z.string().trim().min(2).max(64),
  })
  .strict()

export async function searchAction(input: unknown): Promise<SearchActionResult> {
  const user = await getAuthUser()

  if (user === null) {
    return { ok: false, error: UNAUTHENTICATED }
  }

  const parsed = searchSchema.safeParse(input)

  if (!parsed.success) {
    return { ok: false, error: INVALID }
  }

  if (!(await allowed(rateLimitKey(["search", user.id]), SEARCH_BUDGET))) {
    return { ok: false, error: LIMITED }
  }

  try {
    const roles = await getUserRoles(user.id)
    const data = await runSources({ actorId: user.id, roles }, parsed.data.query)

    return { ok: true, data }
  } catch (error) {
    logger.error("search_failed", { reason: error })

    return { ok: false, error: GENERIC }
  }
}

const interpretSchema = z
  .object({
    query: z.string().trim().min(2).max(200),
    screen: z.enum(["affiliate.marketplace", "merchant.products", "admin.transactions"]),
  })
  .strict()

/** Whether the AI row exists at all on this deployment. */
export async function aiSearchAvailableAction(): Promise<boolean> {
  try {
    const env = getServerEnv()

    return env.GROQ_API_KEY !== undefined
  } catch {
    return false
  }
}

export async function interpretSearchAction(input: unknown): Promise<InterpretResult> {
  const user = await getAuthUser()

  if (user === null) {
    return { ok: false, error: UNAUTHENTICATED, fallback: false }
  }

  const parsed = interpretSchema.safeParse(input)

  if (!parsed.success) {
    return { ok: false, error: INVALID, fallback: false }
  }

  const screen = screenFor(parsed.data.screen)

  if (screen === null) {
    return { ok: false, error: INVALID, fallback: false }
  }

  // The model reads sentences. A two-word query is a search, not a request.
  if (!looksLikeSentence(parsed.data.query)) {
    return { ok: false, error: FALLBACK_MESSAGE, fallback: true }
  }

  let env: ReturnType<typeof getServerEnv>

  try {
    env = getServerEnv()
  } catch {
    return { ok: false, error: FALLBACK_MESSAGE, fallback: true }
  }

  if (env.GROQ_API_KEY === undefined) {
    return { ok: false, error: FALLBACK_MESSAGE, fallback: true }
  }

  if (!(await allowed(rateLimitKey(["search-ai", user.id]), AI_BUDGET))) {
    return {
      ok: false,
      error: "You have used the plain English search a lot this hour. Try again later.",
      fallback: false,
    }
  }

  const sentence = readSentence(parsed.data.query)

  if (sentence === null) {
    return { ok: false, error: FALLBACK_MESSAGE, fallback: true }
  }

  const outcome = await groqJson(
    {
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL,
    },
    buildMessages(screen, sentence, lagosToday(new Date())),
  )

  // Counts, latency and an outcome class. Never the sentence, never the reply.
  logger.info("search_ai", {
    outcome: outcome.ok ? "ok" : outcome.reason,
    latencyMs: outcome.latencyMs,
    attempts: outcome.attempts,
    screen: screen.key,
  })

  if (!outcome.ok) {
    return { ok: false, error: FALLBACK_MESSAGE, fallback: true }
  }

  const interpretation = readInterpretation(screen, outcome.content)

  if (!interpretation.ok) {
    return { ok: false, error: FALLBACK_MESSAGE, fallback: true }
  }

  return {
    ok: true,
    screen: screen.key,
    path: screen.path,
    interpretation: interpretation.interpretation,
  }
}
