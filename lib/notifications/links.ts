// Where a notification's link points.
//
// The database stores a relative path ("/sales"), because a stored absolute URL
// is a stored host name and a stored host name is a value that goes stale, gets
// copied between environments and can be pointed somewhere else by a bad row.
// The host is decided at render time instead, from the catalogue's app and the
// public host map the rest of the product already uses.
//
// This module is imported by client components, so it reads only NEXT_PUBLIC_*
// values, each by its literal name (Next.js inlines nothing else). It is the same
// rule the app switcher follows in components/app-shell/app-shell.tsx: a link
// between apps is an absolute URL to that app's host.
//
// When no host is configured and this is not a development build, the path is
// returned unchanged: the person stays on the host they are already on. That is
// the honest fallback, and docs/notifications.md says so.

import { hostMapFromEnv } from "@/lib/hosts"

import type { NotificationApp } from "./catalog"

const LOCAL_APP_URL = "http://localhost:3000"

/** The absolute URL for one app's path, as a person's browser should open it. */
export function appPath(app: NotificationApp, path: string): string {
  // A stored path that does not start with a slash is not a path. The database
  // refuses one, so this is the belt behind the braces, and it fails closed.
  if (!path.startsWith("/") || path.startsWith("//")) {
    return "/"
  }

  const host = hostMapFromEnv()[app]

  if (host !== undefined) {
    return `https://${host}${path}`
  }

  if (process.env.NEXT_PUBLIC_APP_ENV === "development") {
    return `${LOCAL_APP_URL}${path}`
  }

  return path
}
