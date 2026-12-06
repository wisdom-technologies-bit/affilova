import "server-only"

import {
  readNotificationList,
  readNotificationPreferences,
} from "./queries"
import type { NotificationPage, NotificationPreference } from "./read-types"

// What the full page needs, read once, on the server.
//
// The four hosts render the same component, and this is the one place that
// decides what goes into it, so the affiliate page and the admin page cannot
// drift. It takes the actor rather than reading the session itself: the page
// calls the guard its host requires (requireUser, requirePermission, requireStaffAal2)
// and passes the result in, which is why the route inventory can see the guard in
// the page file.

const FIRST_PAGE = 20

export interface NotificationsScreenData {
  initial: NotificationPage
  preferences: readonly NotificationPreference[]
  nowIso: string
}

export async function loadNotificationsScreen(actor: {
  userId: string
  roles: readonly string[]
}): Promise<NotificationsScreenData> {
  const [initial, preferences] = await Promise.all([
    readNotificationList(actor.userId, { cursor: null, limit: FIRST_PAGE, unreadOnly: false }),
    readNotificationPreferences(actor.userId, actor.roles),
  ])

  return { initial, preferences, nowIso: new Date().toISOString() }
}
