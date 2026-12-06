import type { Metadata } from "next"

import { NotificationsScreen } from "@/components/notifications/notifications-screen"
import { getRequestPath } from "@/lib/current-app"
import { requireUser } from "@/lib/identity/guards"
import { loadNotificationsScreen } from "@/lib/notifications/screen-data"

// The notification centre, served on this host at /notifications.
//
// It is the same screen on all four hosts: the rows are the caller's own, and the
// kinds offered are the ones their roles can receive. It is reached from the bell
// in the topbar and from the account menu, so it is deliberately not a sidebar
// section: it is not a place you work, it is a place you check.

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
}

export default async function NotificationsPage() {
  const nextPath = await getRequestPath()
  const { user, roles } = await requireUser(nextPath)
  const data = await loadNotificationsScreen({ userId: user.id, roles })

  return (
    <NotificationsScreen
      initial={data.initial}
      preferences={data.preferences}
      nowIso={data.nowIso}
    />
  )
}
