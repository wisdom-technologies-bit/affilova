"use client"

import { useState } from "react"
import Link from "next/link"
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

import { AppSwitcher, type SwitcherApp } from "./app-switcher"
import type { NavItem, ShellApp } from "./navigation"
import { SidebarNav } from "./sidebar"
import { UserMenu } from "./user-menu"

// The 64px bar across the top: white, one hairline under it, and nothing else.
//
// Below 1024px it carries the drawer trigger, the wordmark and the two account
// controls, because there is no sidebar to hold them. From 1024px up those
// controls move to the bottom of the sidebar and this bar keeps only the
// hairline, which is what frames the page: no search box, no bell and no badge
// that is not wired to something.
//
// The two copies of the controls are never both on screen: one is display:none
// at every width, so a screen reader and a keyboard only ever find one.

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
        <SheetContent side="left" className="w-72 border-r border-border p-0">
          <SheetHeader className="border-b border-border px-6 py-4 text-left">
            <SheetTitle className="text-dense font-medium text-foreground">{label}</SheetTitle>
            <SheetDescription className="sr-only">
              {`Navigation for the ${label} app`}
            </SheetDescription>
          </SheetHeader>
          <div className="overflow-y-auto px-3 py-4">
            <SidebarNav
              app={app}
              items={items}
              ariaLabel={`${label} sections`}
              onNavigate={() => setOpen(false)}
            />
          </div>
        </SheetContent>
      </Sheet>

      <Link href="/" className="focus-ring rounded-sm lg:hidden">
        <Logo variant="horizontal" className="h-6 w-auto" />
      </Link>

      <div className="ml-auto flex items-center gap-2 lg:hidden">
        <AppSwitcher apps={apps} />
        <UserMenu user={user} />
      </div>
    </header>
  )
}
