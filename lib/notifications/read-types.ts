// The shapes the notification screens pass around.
//
// They live here, not in lib/notifications/actions.ts, because a "use server"
// module may only export async functions: a type exported from one is erased at
// build time and the rule is enforced anyway. Everything here is plain data, so
// it can cross from a server component into a client component.

import type { NotificationKind } from "./catalog"

/** One notification as the bell and the page render it. */
export interface NotificationRow {
  id: string
  kind: NotificationKind
  title: string
  body: string
  /** A relative path, exactly as stored. links.ts turns it into a URL. */
  href: string
  /** ISO instant. */
  createdAt: string
  /** ISO instant, or null when unread. */
  readAt: string | null
}

/** The cheap answer the bell polls: a count and the three newest rows. */
export interface NotificationSummary {
  unread: number
  latest: readonly NotificationRow[]
}

/** One page of the list. */
export interface NotificationPage {
  items: readonly NotificationRow[]
  /** The cursor for the next page, or null at the end. */
  nextCursor: string | null
  unread: number
}

/** One switch on the preferences screen. */
export interface NotificationPreference {
  kind: NotificationKind
  label: string
  description: string
  group: string
  inApp: boolean
  email: boolean
  /** False for money and security: the switch is shown as "Always on". */
  canDisable: boolean
  /** Why a mandatory kind cannot be switched off, in one sentence. */
  mandatoryReason: string | null
}

/** Every result the notification actions answer. */
export type NotificationResult<T> = { ok: true; data: T } | { ok: false; error: string }
