"use server"

import { z } from "zod"

import { getAuthUser, getUserRoles } from "@/lib/identity/session"
import { logger } from "@/lib/logger"
import { rateLimit, rateLimitKey } from "@/lib/rate-limit"

import {
  MANDATORY_KINDS,
  isNotificationKind,
  type NotificationKind,
} from "./catalog"
import {
  markRead,
  readNotificationList,
  readNotificationPreferences,
  readNotificationSummary,
  readUnreadCount,
  savePreference,
} from "./queries"
import type {
  NotificationPage,
  NotificationPreference,
  NotificationResult,
  NotificationSummary,
} from "./read-types"

// The notification centre's server actions.
//
// Every one of them follows the same order, which is the product's rule:
//
//   1. authenticate, from the session cookie and nowhere else;
//   2. authorise: there is no role check, because a notification belongs to the
//      person it was written for and that is the whole permission. What matters
//      is that the actor's id is the ONLY id in the query: the browser never
//      sends one, so user A cannot read or mark user B's rows even by guessing;
//   3. validate with Zod;
//   4. rate limit;
//   5. act, then answer plain data.
//
// No message ever carries a database error, a table name or a constraint name.

const UNAUTHENTICATED = "Sign in again to see your notifications."
const FORBIDDEN = "You do not have access to this."
const INVALID = "That request could not be read."
const GENERIC = "Something went wrong. Try again."

// The bell asks for a summary on mount, on focus and once a minute while the tab
// is visible, so the budget is deliberately generous: four calls a minute is the
// design, and 240 leaves room for several tabs and a retry.
const SUMMARY_BUDGET = { limit: 240, windowSeconds: 60 } as const
const READ_BUDGET = { limit: 120, windowSeconds: 60 } as const
const WRITE_BUDGET = { limit: 60, windowSeconds: 60 } as const

type Actor = { userId: string; roles: string[] }

async function requireActor(): Promise<NotificationResult<Actor>> {
  const user = await getAuthUser()

  if (user === null) {
    return { ok: false, error: UNAUTHENTICATED }
  }

  return { ok: true, data: { userId: user.id, roles: await getUserRoles(user.id) } }
}

async function withinBudget(bucket: string, userId: string, budget: {
  limit: number
  windowSeconds: number
}): Promise<boolean> {
  const result = await rateLimit({
    key: rateLimitKey([bucket, userId]),
    limit: budget.limit,
    windowSeconds: budget.windowSeconds,
    // Notifications are not an expensive resource: a limiter hiccup must not
    // hide somebody's refund notice.
    onError: "allow",
  })

  return result.allowed
}

function failed(event: string, error: unknown): { ok: false; error: string } {
  const code = error instanceof Error ? error.message.trim() : ""

  if (code === "invalid_cursor") {
    return { ok: false, error: "That page has expired. Reload the list." }
  }

  if (code === "mandatory_kind") {
    return { ok: false, error: "That notification cannot be turned off." }
  }

  logger.error(event, { reason: error })

  return { ok: false, error: GENERIC }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** The badge and the three newest rows. */
export async function getNotificationSummaryAction(): Promise<NotificationResult<NotificationSummary>> {
  const actor = await requireActor()

  if (!actor.ok) {
    return actor
  }

  if (!(await withinBudget("notifications-summary", actor.data.userId, SUMMARY_BUDGET))) {
    return { ok: false, error: "Too many requests. Try again in a moment." }
  }

  try {
    return { ok: true, data: await readNotificationSummary(actor.data.userId) }
  } catch (error) {
    return failed("notification_summary_failed", error)
  }
}

const listSchema = z
  .object({
    cursor: z.string().max(200).nullish(),
    limit: z.number().int().min(1).max(50).optional(),
    unreadOnly: z.boolean().optional(),
  })
  .strict()

/** One page of the list. */
export async function listNotificationsAction(
  input: unknown,
): Promise<NotificationResult<NotificationPage>> {
  const actor = await requireActor()

  if (!actor.ok) {
    return actor
  }

  const parsed = listSchema.safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: INVALID }
  }

  if (!(await withinBudget("notifications-list", actor.data.userId, READ_BUDGET))) {
    return { ok: false, error: "Too many requests. Try again in a moment." }
  }

  try {
    return {
      ok: true,
      data: await readNotificationList(actor.data.userId, {
        cursor: parsed.data.cursor === undefined || parsed.data.cursor === null ? null : parsed.data.cursor,
        limit: parsed.data.limit ?? 20,
        unreadOnly: parsed.data.unreadOnly ?? false,
      }),
    }
  } catch (error) {
    return failed("notification_list_failed", error)
  }
}

/** Every kind the caller's roles can receive, with its switches. */
export async function getNotificationPreferencesAction(): Promise<
  NotificationResult<readonly NotificationPreference[]>
> {
  const actor = await requireActor()

  if (!actor.ok) {
    return actor
  }

  if (!(await withinBudget("notifications-preferences", actor.data.userId, READ_BUDGET))) {
    return { ok: false, error: "Too many requests. Try again in a moment." }
  }

  try {
    return {
      ok: true,
      data: await readNotificationPreferences(actor.data.userId, actor.data.roles),
    }
  } catch (error) {
    return failed("notification_preferences_failed", error)
  }
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const markSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(50).optional(),
    all: z.boolean().optional(),
  })
  .strict()

/**
 * Mark one notification, a few, or all of them read.
 *
 * The answer carries the new unread count so the badge can move without a
 * reload, which is the point of the whole interaction.
 */
export async function markNotificationsReadAction(
  input: unknown,
): Promise<NotificationResult<{ marked: number; unread: number }>> {
  const actor = await requireActor()

  if (!actor.ok) {
    return actor
  }

  const parsed = markSchema.safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: INVALID }
  }

  const all = parsed.data.all === true
  const ids = parsed.data.ids === undefined ? null : parsed.data.ids

  if (!all && ids === null) {
    return { ok: false, error: INVALID }
  }

  if (!(await withinBudget("notifications-mark", actor.data.userId, WRITE_BUDGET))) {
    return { ok: false, error: "Too many requests. Try again in a moment." }
  }

  try {
    const marked = await markRead(actor.data.userId, { ids, all })

    return { ok: true, data: { marked, unread: await readUnreadCount(actor.data.userId) } }
  } catch (error) {
    return failed("notification_mark_failed", error)
  }
}

const preferenceSchema = z
  .object({
    kind: z.string().min(1).max(60),
    inApp: z.boolean(),
    email: z.boolean(),
  })
  .strict()

/** Save one switch, and answer the row as it now stands. */
export async function saveNotificationPreferenceAction(
  input: unknown,
): Promise<NotificationResult<NotificationPreference>> {
  const actor = await requireActor()

  if (!actor.ok) {
    return actor
  }

  const parsed = preferenceSchema.safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: INVALID }
  }

  if (!isNotificationKind(parsed.data.kind)) {
    return { ok: false, error: INVALID }
  }

  // A kind the caller's roles cannot receive is not theirs to save: a vendor
  // cannot silence a staff notice, and a customer cannot silence a vendor one.
  const offered = await readNotificationPreferences(actor.data.userId, actor.data.roles)

  if (!offered.some((entry) => entry.kind === parsed.data.kind)) {
    return { ok: false, error: FORBIDDEN }
  }

  const kind: NotificationKind = parsed.data.kind

  if (MANDATORY_KINDS.includes(kind) && (!parsed.data.inApp || !parsed.data.email)) {
    return { ok: false, error: "That notification cannot be turned off." }
  }

  if (!(await withinBudget("notifications-preference", actor.data.userId, WRITE_BUDGET))) {
    return { ok: false, error: "Too many requests. Try again in a moment." }
  }

  try {
    await savePreference(
      actor.data.userId,
      { kind, inApp: parsed.data.inApp, email: parsed.data.email },
      MANDATORY_KINDS,
    )

    const saved = offered.find((entry) => entry.kind === kind)

    if (saved === undefined) {
      return { ok: false, error: GENERIC }
    }

    return {
      ok: true,
      data: { ...saved, inApp: parsed.data.inApp, email: parsed.data.email },
    }
  } catch (error) {
    return failed("notification_preference_save_failed", error)
  }
}
