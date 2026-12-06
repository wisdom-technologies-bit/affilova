import type { Metadata } from "next"

import { NotificationsScreen } from "@/components/notifications/notifications-screen"
import { getRequestPath } from "@/lib/current-app"
import { requirePermission } from "@/lib/identity/guards"
import { loadNotificationsScreen } from "@/lib/notifications/screen-data"

// The notification centre on the merchant host. Same screen, the merchant guard.

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
}

export default async function NotificationsPage() {
  const nextPath = await getRequestPath()
  const { user, roles } = await requirePermission("area:merchant", nextPath)
  const data = await loadNotificationsScreen({ userId: user.id, roles })

  return (
    <NotificationsScreen
      initial={data.initial}
      preferences={data.preferences}
      nowIso={data.nowIso}
    />
  )
}
