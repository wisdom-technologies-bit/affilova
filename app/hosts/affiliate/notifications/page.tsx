import type { Metadata } from "next"

import { NotificationsScreen } from "@/components/notifications/notifications-screen"
import { getRequestPath } from "@/lib/current-app"
import { requirePermission } from "@/lib/identity/guards"
import { loadNotificationsScreen } from "@/lib/notifications/screen-data"

// The notification centre on the affiliate host. The guard is the host's own, so
// a customer with no affiliate role gets the same refusal as every other page in
// this area; the screen itself only ever reads the caller's own rows.

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
}

export default async function NotificationsPage() {
  const nextPath = await getRequestPath()
  const { user, roles } = await requirePermission("area:affiliate", nextPath)
  const data = await loadNotificationsScreen({ userId: user.id, roles })

  return (
    <NotificationsScreen
      initial={data.initial}
      preferences={data.preferences}
      nowIso={data.nowIso}
    />
  )
}
