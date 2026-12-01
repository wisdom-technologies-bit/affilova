"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { Logo } from "@/components/brand/logo"
import { cn } from "@/lib/utils"

import { AppSwitcher, type SwitcherApp } from "./app-switcher"
import { NAV_ICONS } from "./nav-icons"
import { shellPath, type NavItem, type ShellApp } from "./navigation"

// The section list, shared by the fixed sidebar and the mobile drawer.
//
// The current section is worked out from the normalized pathname (see
// shellPath), so the item marked aria-current is the same during the server
// render and after hydration.
//
// A row is 44px tall so it can be hit with a thumb in the drawer, and it is a
// pill: the current section is the dark feature gradient with white text and the
// filled weight of its icon, which is three signals (shape, word, weight) before
// colour is counted. Everything else is muted text on white, with the quiet grey
// on hover.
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
          const Icon = NAV_ICONS[item.icon]

          return (
            <li key={item.path}>
              <Link
                href={item.path}
                aria-current={active ? "page" : undefined}
                onClick={onNavigate}
                className={cn(
                  ITEM_BASE,
                  active
                    ? "bg-feature-gradient text-white"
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
 * The desktop sidebar: the wordmark, the sections, and the one control that
 * belongs to the account rather than to a section.
 *
 * The app switcher sits at the bottom, in a quiet tinted panel: it is the only
 * thing down there, it is not a section, and it should read as a different kind
 * of object from the list above it. The account menu is not here: it is in the
 * topbar, in the same corner on every width.
 *
 * There is no upgrade card and no promotion. The bottom of the sidebar is not
 * advertising space.
 */
export function Sidebar({
  app,
  label,
  items,
  apps,
}: {
  app: ShellApp
  label: string
  items: readonly NavItem[]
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
        {/* A section label is a quiet line of small text, not a heading: it
            names the list, and it never competes with a section title. */}
        <p className="px-3 pb-2 text-caption font-medium tracking-wide text-text-subtle">
          {label}
        </p>
        <SidebarNav app={app} items={items} ariaLabel={`${label} sections`} />
      </div>

      {apps.length === 0 ? null : (
        <div className="shrink-0 p-3">
          <div className="rounded-control bg-tint-neutral-bg p-2">
            <AppSwitcher apps={apps} />
          </div>
        </div>
      )}
    </aside>
  )
}
