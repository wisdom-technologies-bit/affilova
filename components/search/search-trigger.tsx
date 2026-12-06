"use client"

import { useEffect, useState } from "react"

import { MagnifyingGlass } from "@/components/ds/icons"
import { cn } from "@/lib/utils"

// The search trigger in the topbar.
//
// On a wide screen it is a quiet field: a magnifier, the word "Search" and the
// shortcut. On a narrow one it is the same button with only the magnifier, and an
// accessible name that says what it does, because an icon alone is not a label.
//
// The shortcut hint depends on the platform, and the platform is only knowable in
// the browser. So the space for the hint is reserved from the first paint and the
// hint itself is drawn after mount: no layout shift, and no server/client
// mismatch. A person on a Mac reads "⌘K", everybody else reads "Ctrl K".

export interface SearchTriggerProps {
  onOpen: () => void
  className?: string
}

/** "⌘K" on an Apple platform, "Ctrl K" everywhere else. */
export function shortcutLabel(isApple: boolean): string {
  return isApple ? "⌘K" : "Ctrl K"
}

function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") {
    return false
  }

  const platform = navigator.platform ?? ""
  const agent = navigator.userAgent ?? ""

  return /Mac|iPhone|iPad|iPod/.test(platform) || /Mac OS X/.test(agent)
}

export function SearchTrigger({ onOpen, className }: SearchTriggerProps) {
  const [hint, setHint] = useState<string | null>(null)

  useEffect(() => {
    setHint(shortcutLabel(isApplePlatform()))
  }, [])

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Search"
      aria-keyshortcuts="Control+K Meta+K"
      className={cn(
        "focus-ring group inline-flex min-h-control-md items-center gap-2 rounded-md border border-border-control bg-surface-muted px-2 text-small text-text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-foreground sm:px-3",
        className,
      )}
    >
      <MagnifyingGlass size="sm" aria-hidden="true" />
      <span className="hidden sm:inline">Search</span>
      {/* Reserved from the first paint, filled after mount: no shift either way. */}
      <span aria-hidden="true" className="hidden min-w-[3.25rem] justify-end text-caption text-text-subtle sm:inline-flex">
        {hint === null ? "" : hint}
      </span>
    </button>
  )
}
