"use client"

import { forwardRef } from "react"

import { Bell } from "@/components/ds/icons"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

// The bell button itself, with its badge.
//
// It is separate from the panel because it is the part with rules that must not
// drift: a 44px target, the Phosphor bell, a count that is a number and never
// only a colour, a name that says the count in words, and a cap so a busy week
// does not widen the topbar. Rendering it in a test needs no session, no timer
// and no network.

export const BADGE_CAP = 99

export interface BellTriggerProps {
  unread: number
  className?: string
}

export function bellLabel(unread: number): string {
  return unread > 0 ? `Notifications, ${unread} unread` : "Notifications"
}

export function badgeText(unread: number): string | null {
  if (unread <= 0) {
    return null
  }

  return unread > BADGE_CAP ? `${BADGE_CAP}+` : String(unread)
}

export const BellTrigger = forwardRef<HTMLButtonElement, BellTriggerProps>(function BellTrigger(
  { unread, className, ...rest },
  ref,
) {
  const badge = badgeText(unread)

  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="icon"
      aria-label={bellLabel(unread)}
      className={cn("relative", className)}
      {...rest}
    >
      <Bell size="md" />
      {badge === null ? null : (
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-caption font-medium text-white tabular"
        >
          {badge}
        </span>
      )}
    </Button>
  )
})
