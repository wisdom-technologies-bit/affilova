import type { Metadata } from "next"

import { NotificationsScreen } from "@/components/notifications/notifications-screen"
import { getRequestPath } from "@/lib/current-app"
import { requirePermission } from "@/lib/identity/guards"
import { loadNotificationsScreen } from "@/lib/notifications/screen-data"

// The notification centre on the admin host.
//
// Staff rows are the ones this page exists for: a withdrawal waiting, a dispute
// running out of time, a reconciliation that did not agree. The guard is the
// staff guard, so the AAL2 rule that protects every other admin screen protects
// this one too.

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
}

export default async function NotificationsPage() {
  const nextPath = await getRequestPath()
  const { user, roles } = await requirePermission("area:admin", nextPath)
  const data = await loadNotificationsScreen({ userId: user.id, roles })

  return (
    <NotificationsScreen
      initial={data.initial}
      preferences={data.preferences}
      nowIso={data.nowIso}
    />
  )
}
