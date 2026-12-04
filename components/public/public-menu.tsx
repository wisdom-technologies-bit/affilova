"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { List, X } from "@/components/ds/icons-client"

// The phone menu, as a disclosure.
//
// Under 1024px the five links do not fit beside a wordmark and two actions, so
// they move behind one button. The button says what it does, the panel is in the
// document and hidden when closed (so it is part of the page for a reader and for
// a screenshot rather than appearing only after script runs), and the state is
// carried by aria-expanded rather than by the icon.
//
// The keyboard contract, which is the whole reason this is a client component:
//
//   * opening moves focus to the first link, so a keyboard user lands in the menu
//     instead of having to tab back through the header;
//   * Escape closes it and returns focus to the button that opened it;
//   * a pointer press outside closes it, without stealing focus;
//   * every row is 48px, which is the touch target the design system asks for on
//     a phone.
//
// The links are plain data, not components: this file is reached from a server
// component, and a function cannot cross that boundary.

export interface PublicNavLink {
  label: string
  href: string
}

export function PublicMenu({ links, currentPath }: { links: readonly PublicNavLink[]; currentPath: string }) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const firstLinkRef = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }

    firstLinkRef.current?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation()
        setOpen(false)
        buttonRef.current?.focus()
      }
    }

    function onPointerDown(event: PointerEvent) {
      const target = event.target

      if (!(target instanceof Node)) {
        return
      }

      if (panelRef.current?.contains(target) === true || buttonRef.current?.contains(target) === true) {
        return
      }

      setOpen(false)
    }

    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown)

    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown)
    }
  }, [open])

  return (
    <div className="lg:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="public-menu-panel"
        onClick={() => setOpen((value) => !value)}
        className="focus-ring inline-flex h-control-md items-center gap-2 rounded-control border border-border-control px-3 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-subtle"
      >
        {open ? <X aria-hidden="true" size="sm" /> : <List aria-hidden="true" size="sm" />}
        Menu
      </button>

      <div
        ref={panelRef}
        id="public-menu-panel"
        hidden={!open}
        className="absolute inset-x-0 top-[72px] border-b border-border bg-background px-6 pb-4 shadow-overlay"
      >
        <nav aria-label="Public pages">
          <ul className="divide-y divide-border">
            {links.map((link, index) => {
              const current = link.href === currentPath

              return (
                <li key={link.href}>
                  <Link
                    ref={index === 0 ? firstLinkRef : undefined}
                    href={link.href}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`focus-ring flex min-h-12 items-center text-body transition-colors duration-150 hover:text-brand-700 ${
                      current ? "font-medium text-brand-700 underline decoration-brand-500 underline-offset-4" : "text-foreground"
                    }`}
                  >
                    {link.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="mt-4 flex flex-col gap-2">
          <Link
            href="/sign-in"
            onClick={() => setOpen(false)}
            className="focus-ring flex min-h-12 items-center text-body text-foreground transition-colors duration-150 hover:text-brand-700"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            onClick={() => setOpen(false)}
            className="focus-ring inline-flex min-h-12 items-center justify-center rounded-control bg-primary px-4 text-dense font-medium text-primary-foreground transition-colors duration-150 hover:bg-brand-700"
          >
            Get started
          </Link>
        </div>
      </div>
    </div>
  )
}
