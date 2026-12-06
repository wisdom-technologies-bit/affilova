import "server-only"

import { logger } from "@/lib/logger"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

import {
  BODY_LIMIT,
  NOTIFICATION_KINDS,
  TITLE_LIMIT,
  buildNotification,
  canDisableKind,
  pathFor,
  type NotificationKind,
  type NotificationPayloads,
} from "./catalog"

// Writing a notification, from the place the product already did the thing.
//
// The rule this module exists to keep: a notification is written AFTER the
// primary operation, it can never change the primary result, and it can never
// make it slower than the one database round trip it is. So every path here
// catches everything and answers a boolean, and a caller writes:
//
//   await notify({ userId, kind: "vendor.sale", payload })
//
// on the line after the operation succeeded, with no try/catch of its own.
//
// Two rules behind that:
//
//   * never inside a money transaction. The callers are server actions and job
//     handlers, which run after the database function they called has committed.
//     Nothing here touches the ledger, a refund, a payout or a webhook.
//   * never with personal data in the log. A failure logs the kind and a short
//     reason, nothing else: no address, no order number, no body.
//
// Idempotency is the database's: a dedupe key makes the second write a no-op, so
// a job retried or a webhook delivered twice writes one row and not two.

/** What the writer needs from a store, so a test can supply its own. */
export interface NotificationStore {
  /**
   * Write one row. Answers the new id, or null when nothing was written (a
   * duplicate, a kind the catalogue does not know, a switched-off kind).
   */
  write: (input: {
    userId: string
    kind: string
    title: string
    body: string
    href: string
    dedupeKey: string | null
    optional: boolean
  }) => Promise<string | null>
}

export interface NotifyInput<K extends NotificationKind> {
  /** The person it is for. From the database, never from the browser. */
  userId: string
  kind: K
  payload: NotificationPayloads[K]
  /**
   * The event's own key: "order_paid:<order id>:vendor". One notification per
   * key per person, however many times the event is delivered.
   */
  dedupeKey?: string | null
}

const MAX_REASON_LENGTH = 120

/**
 * Cut a sentence to the table's limit, on a word boundary where there is one.
 *
 * A long product title is real data, and a notification that fails the CHECK
 * would be a row nobody ever sees. Trimming with an ellipsis keeps the row and
 * the meaning.
 */
export function clampText(value: string, limit: number): string {
  if (value.length <= limit) {
    return value
  }

  const cut = value.slice(0, limit - 1)
  const space = cut.lastIndexOf(" ")
  const kept = space > limit / 2 ? cut.slice(0, space) : cut

  return `${kept.trimEnd()}…`
}

function shortReason(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : ""

  const trimmed = raw.trim()

  return trimmed === "" ? "unknown" : trimmed.slice(0, MAX_REASON_LENGTH)
}

/**
 * Build, then write, one notification. Never throws.
 *
 * A missing or malformed user id is a no-op: there is nobody to tell, and a
 * producer should not have to care.
 */
export async function deliverNotification<K extends NotificationKind>(
  input: NotifyInput<K>,
  store: NotificationStore,
): Promise<boolean> {
  if (typeof input.userId !== "string" || input.userId.trim() === "") {
    return false
  }

  try {
    const text = buildNotification(input.kind, input.payload)
    const href = pathFor(input.kind, input.payload)

    const id = await store.write({
      userId: input.userId,
      kind: input.kind,
      title: clampText(text.title, TITLE_LIMIT),
      body: clampText(text.body, BODY_LIMIT),
      href,
      dedupeKey: input.dedupeKey === undefined ? null : input.dedupeKey,
      optional: canDisableKind(input.kind),
    })

    return typeof id === "string" && id !== ""
  } catch (error) {
    // A structured warning with no personal data: the kind and why, nothing else.
    logger.warn("notification_write_failed", {
      kind: input.kind,
      reason: shortReason(error),
    })

    return false
  }
}

/**
 * One notification for each of several people, best effort.
 *
 * Staff events (a withdrawal waiting for approval) go to every account holding
 * the role. One failure is one missing row, never a failed operation.
 */
export async function deliverNotifications<K extends NotificationKind>(
  input: Omit<NotifyInput<K>, "userId" | "dedupeKey"> & {
    userIds: readonly string[]
    /** A function, so the key can carry the recipient without leaking one. */
    dedupeKey: (userId: string) => string
  },
  store: NotificationStore,
): Promise<number> {
  let written = 0

  for (const userId of input.userIds) {
    const ok = await deliverNotification(
      {
        userId,
        kind: input.kind,
        payload: input.payload,
        dedupeKey: input.dedupeKey(userId),
      },
      store,
    )

    if (ok) {
      written += 1
    }
  }

  return written
}

/** The real store: one RPC call, with the catalogue's allow list. */
export const rpcNotificationStore: NotificationStore = {
  async write(input) {
    const { data, error } = await getSupabaseAdminClient().rpc("create_notification", {
      p_user: input.userId,
      p_kind: input.kind,
      p_title: input.title,
      p_body: input.body,
      p_href: input.href,
      p_dedupe_key: input.dedupeKey,
      // The catalogue is the allow list. A kind it does not know is ignored by
      // the database, which is the second half of the same rule in TypeScript.
      p_allowed_kinds: [...NOTIFICATION_KINDS],
      p_optional: input.optional,
    })

    if (error) {
      throw new Error(typeof error.message === "string" ? error.message : "create_notification")
    }

    return typeof data === "string" && data !== "" ? data : null
  },
}

/** Write one notification, best effort. The call a producer makes. */
export async function notify<K extends NotificationKind>(input: NotifyInput<K>): Promise<boolean> {
  return deliverNotification(input, rpcNotificationStore)
}

/** Write one notification per person, best effort. */
export async function notifyMany<K extends NotificationKind>(
  input: Omit<NotifyInput<K>, "userId" | "dedupeKey"> & {
    userIds: readonly string[]
    dedupeKey: (userId: string) => string
  },
): Promise<number> {
  return deliverNotifications(input, rpcNotificationStore)
}
