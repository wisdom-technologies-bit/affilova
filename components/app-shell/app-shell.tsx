import { appUrl } from "@/lib/identity/app-urls"
import type { AccountSummary } from "@/lib/identity/account-summary"
import { can } from "@/lib/identity/permissions"
import type { AppRole } from "@/lib/identity/session"

import type { SwitcherApp } from "./app-switcher"
import { SHELL_NAVIGATION, type ShellApp } from "./navigation"
import { Sidebar } from "./sidebar"
import { Topbar } from "./topbar"

// The frame every signed-in app is drawn in: a fixed 264px sidebar from lg up,
// a drawer below it, a 64px topbar, and the page inside a 1280px column on a
// very light grey page. A card on that page is white with a 1px border, so the
// one strong green is the active section and the one primary action.
//
// The role checks for the sections themselves are in the layouts, which run
// before this renders. The only decision here is which other apps the account
// may open.

const APP_ACTIONS = [
  { key: "account", label: "Account", action: "area:account" },
  { key: "affiliate", label: "Affiliate", action: "area:affiliate" },
  { key: "merchant", label: "Merchant", action: "area:merchant" },
  { key: "admin", label: "Admin", action: "area:admin" },
] as const

/**
 * The other apps this account may open, with a link to each host.
 *
 * The marketplace is listed for everyone: it is the public site, not a
 * permission. The app being viewed is left out.
 *
 * Every field is a string, because this list is handed to the "use client" app
 * switcher. Exported so components/app-shell/nav-boundary.test.ts can check that
 * it survives the trip as plain data.
 */
export function switcherApps(app: ShellApp, roles: readonly AppRole[]): SwitcherApp[] {
  const entries: SwitcherApp[] = []

  for (const entry of APP_ACTIONS) {
    if (entry.key !== app && can(roles, entry.action)) {
      entries.push({
        key: entry.key,
        label: entry.label,
        href: appUrl(entry.key, "/"),
      })
    }
  }

  entries.push({ key: "public", label: "Marketplace", href: appUrl("public", "/") })

  return entries
}

export function AppShell({
  app,
  roles,
  user,
  children,
}: {
  app: ShellApp
  roles: readonly AppRole[]
  user: AccountSummary
  children: React.ReactNode
}) {
  const nav = SHELL_NAVIGATION[app]

  // Everything below the frame is plain data: a label, a path and an icon key per
  // section, and a label and an href per app. Sidebar and Topbar are client
  // components, so nothing here may be a function (Sentry AFFILOVA-4). The icons
  // are resolved from their keys inside those components, in ./nav-icons.ts.
  return (
    <div className="min-h-screen bg-surface-subtle text-foreground">
      <a
        href="#main-content"
        className="focus-ring sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:border focus:border-border-control focus:bg-background focus:px-4 focus:py-2 focus:text-dense focus:font-medium focus:text-foreground"
      >
        Skip to content
      </a>

      <Sidebar app={app} label={nav.label} items={nav.items} apps={switcherApps(app, roles)} />

      <div className="lg:pl-sidebar">
        <Topbar app={app} label={nav.label} items={nav.items} user={user} apps={switcherApps(app, roles)} />

        <main
          id="main-content"
          tabIndex={-1}
          className="container-dashboard py-8 focus-visible:outline-none sm:py-10"
        >
          {children}
        </main>
      </div>
    </div>
  )
}
