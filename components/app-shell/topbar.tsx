"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { List } from "@/components/ds/icons"

import { Logo } from "@/components/brand/logo"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import type { AccountSummary } from "@/lib/identity/account-summary"

import { NotificationBell } from "@/components/notifications/bell"
import { SearchEntry } from "@/components/search/search-entry"

import { AppSwitcher, type SwitcherApp } from "./app-switcher"
import { shellPath, type NavItem, type ShellApp } from "./navigation"
import { SidebarNav } from "./sidebar"
import { UserMenu } from "./user-menu"

// The 64px bar across the top: white, one hairline under it, and the two things
// that belong to the frame rather than to a page.
//
// Left: a quiet chip naming the app you are in ("Affiliate", "Merchant",
// "Account", "Admin"), so a screenshot of any screen says where it came from. On
// a phone the chip is joined by the current section's name, because the sidebar
// is behind a drawer there and the bar is the only place a title can live.
//
// Right, in this order: the search trigger, the notification bell and the account
// menu. The order is the one a person expects and the one the whole product
// follows: find something, then see what happened, then who you are. The account
// menu sits in the corner on every width, which is where a person looks for it.
//
// The app switcher is not here: it belongs to the bottom of the sidebar, where
// the things that are not a section live. On a phone the drawer carries it in the
// same place.
//
// Every control in this bar is wired to something real. The search trigger opens
// the command palette (components/search), the bell opens the notification centre
// (components/notifications), and neither is decoration: the palette searches the
// caller's own records through the server, and the bell reads rows the product
// wrote when things actually happened. A badge here is a count of unread rows,
// never an invitation to buy something.

/** The app's own name for the chip. One word, so the bar never wraps. */
const APP_CHIP: Record<ShellApp, string> = {
  affiliate: "Affiliate",
  merchant: "Merchant",
  account: "Account",
  admin: "Admin",
}

export function Topbar({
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
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const current = shellPath(pathname, app)
  const currentItem = items.find((item) => item.path === current)

  return (
    <header className="sticky top-0 z-30 flex h-topbar items-center gap-3 border-b border-border bg-background px-4 sm:px-6">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Open navigation"
          >
            <List className="h-5 w-5" aria-hidden="true" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="flex w-72 flex-col border-r border-border p-0">
          <SheetHeader className="border-b border-border px-6 py-4 text-left">
            <SheetTitle className="text-dense font-medium text-foreground">{label}</SheetTitle>
            <SheetDescription className="sr-only">
              {`Navigation for the ${label} app`}
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-3 py-4">
            <SidebarNav
              app={app}
              items={items}
              ariaLabel={`${label} sections`}
              onNavigate={() => setOpen(false)}
            />
          </div>
          {apps.length === 0 ? null : (
            <div className="shrink-0 border-t border-border p-3">
              <div className="rounded-control bg-tint-neutral-bg p-2">
                <AppSwitcher apps={apps} />
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Link href="/" className="focus-ring rounded-sm lg:hidden">
        <Logo variant="horizontal" className="h-6 w-auto" />
      </Link>

      {/* The app chip. Quiet: a tinted pill, not a heading. */}
      <span className="hidden items-center rounded-full bg-tint-neutral-bg px-3 py-1 text-caption font-medium text-tint-neutral-fg sm:inline-flex">
        {APP_CHIP[app]}
      </span>

      {/* The page title, on a phone only: the sidebar is a drawer at this width. */}
      {currentItem === undefined ? null : (
        <span className="min-w-0 truncate text-dense font-medium text-foreground lg:hidden">
          {currentItem.label}
        </span>
      )}

      <div className="ml-auto flex items-center gap-2">
        <SearchEntry app={app} userId={user.userId} />
        <NotificationBell />
        <UserMenu user={user} showCaret />
      </div>
    </header>
  )
}
