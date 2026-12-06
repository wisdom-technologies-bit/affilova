import "server-only"

import { logger } from "@/lib/logger"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

import {
  NOTIFICATION_BY_KIND,
  isNotificationKind,
  kindsForRoles,
  mandatoryReasonFor,
  type NotificationKind,
} from "./catalog"
import type {
  NotificationPage,
  NotificationPreference,
  NotificationRow,
  NotificationSummary,
} from "./read-types"

// The read side of the notification centre.
//
// Every function takes the actor's id from its caller, and its caller took it
// from the session. The id is never accepted from the browser: an action that
// did would be an action that could read somebody else's notifications, which is
// the one thing this feature must never allow. The database function repeats the
// filter, so a mistake here is not a leak.
//
// The JSON answers are treated as untrusted: they come from the network and from
// an untyped RPC call, so every field is checked before it is used.

/** The cursor is opaque to the browser: it is a JSON object, encoded as text. */
export interface ListInput {
  cursor: string | null
  limit: number
  unreadOnly: boolean
}

const MAX_CURSOR_LENGTH = 200

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(source: Record<string, unknown>, key: string): string | null {
  const value = source[key]

  return typeof value === "string" && value.trim() !== "" ? value : null
}

function count(source: Record<string, unknown>, key: string): number {
  const value = source[key]

  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0
}

/** One row, or null when the shape is not what this module writes. */
export function toNotificationRow(value: unknown): NotificationRow | null {
  const record = asRecord(value)

  if (record === null) {
    return null
  }

  const id = text(record, "id")
  const kind = text(record, "kind")
  const title = text(record, "title")
  const body = text(record, "body")
  const href = text(record, "href")
  const createdAt = text(record, "created_at")

  if (id === null || kind === null || title === null || body === null || href === null) {
    return null
  }

  if (createdAt === null || !isNotificationKind(kind)) {
    return null
  }

  const readAt = text(record, "read_at")

  return { id, kind, title, body, href, createdAt, readAt }
}

function rowsOf(value: unknown): NotificationRow[] {
  if (!Array.isArray(value)) {
    return []
  }

  const rows: NotificationRow[] = []

  for (const entry of value) {
    const row = toNotificationRow(entry)

    if (row !== null) {
      rows.push(row)
    }
  }

  return rows
}

/** The cursor for the next page, or null. It must parse as JSON to be used. */
function toCursor(value: unknown): string | null {
  if (typeof value !== "string" || value === "" || value.length > MAX_CURSOR_LENGTH) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(value)

    return typeof parsed === "object" && parsed !== null ? value : null
  } catch {
    return null
  }
}

/** The badge and the three newest rows: what the bell asks for most often. */
export async function readNotificationSummary(actor: string): Promise<NotificationSummary> {
  const { data, error } = await getSupabaseAdminClient().rpc("notification_summary", {
    p_actor: actor,
  })

  if (error) {
    throw new Error("notification_summary_failed")
  }

  const record = asRecord(data)

  if (record === null) {
    return { unread: 0, latest: [] }
  }

  return { unread: count(record, "unread"), latest: rowsOf(record.latest) }
}

/** One page of the list, newest first. */
export async function readNotificationList(actor: string, input: ListInput): Promise<NotificationPage> {
  let cursor: unknown = null

  if (input.cursor !== null) {
    try {
      cursor = JSON.parse(input.cursor)
    } catch {
      throw new Error("invalid_cursor")
    }
  }

  const { data, error } = await getSupabaseAdminClient().rpc("list_notifications", {
    p_actor: actor,
    p_cursor: cursor,
    p_limit: input.limit,
    p_unread_only: input.unreadOnly,
  })

  if (error) {
    const code = typeof error.message === "string" ? error.message.trim() : ""

    throw new Error(code === "invalid_cursor" ? "invalid_cursor" : "notification_list_failed")
  }

  const record = asRecord(data)

  if (record === null) {
    return { items: [], nextCursor: null, unread: 0 }
  }

  return {
    items: rowsOf(record.items),
    nextCursor: toCursor(record.next_cursor),
    unread: count(record, "unread"),
  }
}

/** The unread count on its own, for the mark-read answers. */
export async function readUnreadCount(actor: string): Promise<number> {
  const { data, error } = await getSupabaseAdminClient().rpc("unread_notification_count", {
    p_actor: actor,
  })

  if (error) {
    throw new Error("notification_count_failed")
  }

  return typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : 0
}

/** Mark some of the actor's rows read, or all of them. Answers how many changed. */
export async function markRead(
  actor: string,
  input: { ids: readonly string[] | null; all: boolean },
): Promise<number> {
  const { data, error } = await getSupabaseAdminClient().rpc("mark_notifications_read", {
    p_actor: actor,
    p_ids: input.ids === null ? null : [...input.ids],
    p_all: input.all,
  })

  if (error) {
    throw new Error("notification_mark_failed")
  }

  return typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : 0
}

/**
 * Every kind the person's roles can receive, with the switch each one has.
 *
 * A stored preference row wins; without one, the catalogue's default is used,
 * which is on for both channels. A kind whose roles the person no longer holds is
 * not listed at all, so a former vendor is not offered a vendor switch.
 */
export async function readNotificationPreferences(
  actor: string,
  roles: readonly string[],
): Promise<readonly NotificationPreference[]> {
  const kinds = kindsForRoles(roles)

  if (kinds.length === 0) {
    return []
  }

  const { data, error } = await getSupabaseAdminClient()
    .from("notification_preferences")
    .select("kind, in_app, email")
    .eq("user_id", actor)

  if (error) {
    // A missing preference table is not a reason to hide the screen: the
    // catalogue's defaults are a complete answer on their own.
    logger.warn("notification_preferences_read_failed", { reason: "query" })
  }

  const stored = new Map<string, { inApp: boolean; email: boolean }>()

  for (const entry of Array.isArray(data) ? data : []) {
    const record = asRecord(entry)
    const kind = record === null ? null : text(record, "kind")

    if (record === null || kind === null || !isNotificationKind(kind)) {
      continue
    }

    stored.set(kind, {
      inApp: record.in_app !== false,
      email: record.email !== false,
    })
  }

  return kinds.map((kind) => {
    const catalog = NOTIFICATION_BY_KIND[kind]
    const saved = stored.get(kind)

    return {
      kind,
      label: catalog.label,
      description: catalog.description,
      group: catalog.group,
      inApp: saved === undefined ? true : saved.inApp,
      email: saved === undefined ? true : saved.email,
      canDisable: catalog.canDisable,
      mandatoryReason: mandatoryReasonFor(kind),
    }
  })
}

/** Save one switch. The database refuses a mandatory kind, and so does this. */
export async function savePreference(
  actor: string,
  input: { kind: NotificationKind; inApp: boolean; email: boolean },
  mandatory: readonly NotificationKind[],
): Promise<NotificationKind | null> {
  if (mandatory.includes(input.kind) && (!input.inApp || !input.email)) {
    throw new Error("mandatory_kind")
  }

  const { error } = await getSupabaseAdminClient().rpc("set_notification_preference", {
    p_actor: actor,
    p_kind: input.kind,
    p_in_app: input.inApp,
    p_email: input.email,
    p_mandatory: [...mandatory],
  })

  if (error) {
    const code = typeof error.message === "string" ? error.message.trim() : ""

    throw new Error(code === "mandatory_kind" ? "mandatory_kind" : "preference_save_failed")
  }

  return input.kind
}
