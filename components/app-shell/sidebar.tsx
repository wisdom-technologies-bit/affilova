"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { Logo } from "@/components/brand/logo"
import type { AccountSummary } from "@/lib/identity/account-summary"
import { cn } from "@/lib/utils"

import { AppSwitcher, type SwitcherApp } from "./app-switcher"
import { shellPath, type NavItem, type ShellApp } from "./navigation"
import { UserMenu } from "./user-menu"

// The section list, shared by the fixed sidebar and the mobile drawer.
//
// The current section is worked out from the normalized pathname (see
// shellPath), so the item marked aria-current is the same during the server
// render and after hydration.
//
// A row is 44px tall so it can be hit with a thumb in the drawer, and it is a
// pill: the current section is a brand-900 pill with white text and the filled
// weight of its icon, which is three signals (shape, word, weight) before colour
// is counted. Everything else is muted text on white, with the quiet grey on
// hover.
const ITEM_BASE =
  "focus-ring flex min-h-control-md items-center gap-3 rounded-full px-3 text-dense font-medium transition-colors duration-150"

export function SidebarNav({
  app,
  items,
  ariaLabel,
  onNavigate,
}: {
  app: ShellApp
  items: readonly NavItem[]
  ariaLabel: string
  onNavigate?: () => void
}) {
  const pathname = usePathname()
  const current = shellPath(pathname, app)

  return (
    <nav aria-label={ariaLabel}>
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const active = item.path === current
          const Icon = item.icon

          return (
            <li key={item.path}>
              <Link
                href={item.path}
                aria-current={active ? "page" : undefined}
                onClick={onNavigate}
                className={cn(
                  ITEM_BASE,
                  active
                    ? "bg-brand-900 text-white"
                    : "text-text-muted hover:bg-surface-muted hover:text-foreground",
                )}
              >
                <Icon
                  size="md"
                  weight={active ? "fill" : "regular"}
                  className="shrink-0"
                />
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/**
 * The desktop sidebar: the wordmark, the sections, and the two controls that
 * belong to the account rather than to a section.
 *
 * The app switcher and the account menu sit at the bottom, where they are out of
 * the way of the sections and still one click from anywhere. There is no upgrade
 * card and no promotion here: the bottom of the sidebar is not advertising
 * space.
 */
export function Sidebar({
  app,
  label,
  items,
  user,
  apps,
}: {
  app: ShellApp
  label: string
  items: readonly NavItem[]
  user: AccountSummary
  apps: readonly SwitcherApp[]
}) {
  return (
    <aside
      aria-label={`${label} sidebar`}
      className="hidden border-r border-border bg-background lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-sidebar lg:flex-col"
    >
      <div className="flex h-topbar shrink-0 items-center px-5">
        <Link href="/" className="focus-ring rounded-sm">
          <Logo variant="horizontal" className="h-6 w-auto" />
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
        <p className="px-3 pb-2 text-small font-medium text-text-subtle">{label}</p>
        <SidebarNav app={app} items={items} ariaLabel={`${label} sections`} />
      </div>

      <div className="shrink-0 border-t border-border p-3">
        <div className="flex flex-col gap-2">
          <AppSwitcher apps={apps} />
          <UserMenu user={user} />
        </div>
      </div>
    </aside>
  )
}
