"use client"

import { useCallback, useEffect, useState } from "react"

import type { SearchApp } from "@/lib/search/types"

import { SearchPalette } from "./palette"
import { SearchTrigger } from "./search-trigger"

// The trigger and the palette, and the shortcuts that open them.
//
// Three ways in, and they are the three people expect:
//
//   * the button in the topbar;
//   * Cmd+K on a Mac, Ctrl+K everywhere else, from any screen;
//   * "/" when focus is not already in something you can type into, which is the
//     shortcut every search-first product has.
//
// Escape is Radix's: the dialog closes and focus goes back to whatever opened it,
// through lib/a11y/focus-return.ts. The listener here only ever opens.

function isTypingTarget(target: EventTarget | null): boolean {
  if (target === null || typeof (target as HTMLElement).tagName !== "string") {
    return false
  }

  const element = target as HTMLElement
  const tag = element.tagName.toLowerCase()

  return (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    element.isContentEditable === true
  )
}

export function SearchEntry({ app, userId }: { app: SearchApp; userId: string }) {
  const [open, setOpen] = useState(false)

  const openPalette = useCallback(() => {
    setOpen(true)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = event.metaKey || event.ctrlKey

      if (command && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setOpen((previous) => !previous)

        return
      }

      if (event.key === "/" && !command && !event.altKey && !isTypingTarget(event.target)) {
        event.preventDefault()
        setOpen(true)
      }
    }

    window.addEventListener("keydown", onKeyDown)

    return () => {
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [])

  return (
    <>
      <SearchTrigger onOpen={openPalette} />
      <SearchPalette app={app} userId={userId} open={open} onOpenChange={setOpen} />
    </>
  )
}
