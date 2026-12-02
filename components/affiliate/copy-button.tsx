"use client"

import {
  Check,
  Copy,
} from "@/components/ds/icons"
import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

// Copy a value to the clipboard, and say so.
//
// The confirmation is written into a live region beside the button, so it is
// heard as well as seen, and it clears itself after two seconds. Two things
// decide whether it is also drawn: `iconOnly` buttons have no room for a word
// inside them, so the confirmation appears beside the button; a button with a
// label changes its own label instead, and the live region stays for a screen
// reader only.
//
// When the clipboard is not available (an old browser, a denied permission) the
// button says so in words instead of pretending it worked.
//
// This is the inline form: the value is already on the page next to the button.
// Where the value is not visible, use CopyField from components/ds, which puts it
// in a read-only input beside the button.

/** How long the confirmation stays: two seconds, then the button is quiet again. */
export const COPY_CONFIRM_MS = 2000

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  ariaLabel,
  iconOnly = false,
  className,
}: {
  value: string
  /** The visible word. Ignored when `iconOnly` is set. */
  label?: string
  /** The word the confirmation reads: "Copied". */
  copiedLabel?: string
  /**
   * The button's accessible name, required when it has no visible word:
   * "Copy link for The Calm Notebook".
   */
  ariaLabel?: string
  /** Draws the mark alone, for a pill that already shows the value. */
  iconOnly?: boolean
  className?: string
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current !== null) {
        clearTimeout(timer.current)
      }
    }
  }, [])

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value)
      setState("copied")
    } catch {
      setState("failed")
    }

    if (timer.current !== null) {
      clearTimeout(timer.current)
    }

    timer.current = setTimeout(() => setState("idle"), COPY_CONFIRM_MS)
  }

  const text = state === "copied" ? copiedLabel : state === "failed" ? "Copy failed" : label
  const Icon = state === "copied" ? Check : Copy

  // The one case where the confirmation is drawn as well as announced: a button
  // with no word in it cannot show that anything happened.
  const visible = iconOnly && state !== "idle"

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          void copy()
        }}
        aria-label={iconOnly ? (ariaLabel ?? label) : undefined}
        className={cn(
          "focus-ring inline-flex items-center gap-1.5 rounded-control border border-border-control bg-background font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted",
          iconOnly ? "h-control-md w-11 shrink-0 justify-center" : "min-h-control-md px-3 text-small",
          className,
        )}
      >
        <Icon aria-hidden="true" size="sm" className="shrink-0" />
        {iconOnly ? null : text}
      </button>

      <span
        aria-live="polite"
        className={cn(
          "text-small font-medium",
          state === "failed" ? "text-danger" : "text-success",
          visible ? undefined : "sr-only",
        )}
      >
        {state === "idle" ? "" : text}
      </span>
    </span>
  )
}
