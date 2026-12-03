import Link from "next/link"

import { Logo } from "@/components/brand/logo"

import { PublicMenu, type PublicNavLink } from "./public-menu"

// The header the three new public pages share.
//
// Sticky, white, a hairline rule under it and 72px tall: the page's own content
// starts at a known line, so the hero can be measured against it and the
// screenshots agree at every width.
//
// The links are the five pages a visitor deciding whether to use the product
// needs, in the order they ask the question: how it works, what it costs, sell,
// promote, browse. The current one carries aria-current and a visible underline,
// so the state is a word and a shape rather than a colour on its own.
//
// `currentPath` is passed in rather than read from the request. Every page here
// is statically rendered, and reading the pathname would make each one dynamic
// for the sake of one attribute.
//
// Under 1024px the links collapse into PublicMenu, which owns the keyboard
// behaviour; this file stays a server component, so the page ships one small
// client island instead of the whole header.

export const PUBLIC_NAV_LINKS: readonly PublicNavLink[] = [
  { label: "How it works", href: "/how-it-works" },
  { label: "Pricing", href: "/pricing" },
  { label: "For vendors", href: "/for-vendors" },
  { label: "For affiliates", href: "/for-affiliates" },
  { label: "Marketplace", href: "/marketplace" },
]

export function PublicHeader({ currentPath }: { currentPath: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <div className="mx-auto flex h-[72px] w-full max-w-public items-center justify-between gap-6 px-6">
        <Link
          href="/"
          aria-label="Affilova home"
          // The wordmark is the link home, so on the home page it is the current
          // page and says so. On every other page it is a way back.
          aria-current={currentPath === "/" ? "page" : undefined}
          className="focus-ring inline-flex min-h-11 items-center rounded-sm"
        >
          <Logo variant="horizontal" tone="light" className="h-8 w-auto" />
        </Link>

        <nav aria-label="Public pages" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {PUBLIC_NAV_LINKS.map((link) => {
              const current = link.href === currentPath

              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={current ? "page" : undefined}
                    className={`focus-ring inline-flex h-control-md items-center rounded-sm px-3 text-dense transition-colors duration-150 hover:text-brand-700 ${
                      current
                        ? "font-medium text-brand-700 underline decoration-brand-500 decoration-2 underline-offset-8"
                        : "text-text-muted"
                    }`}
                  >
                    {link.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <Link
            href="/sign-in"
            className="focus-ring inline-flex h-control-md items-center rounded-sm px-3 text-dense text-foreground transition-colors duration-150 hover:text-brand-700"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="focus-ring inline-flex h-control-md items-center justify-center rounded-control bg-primary px-4 text-dense font-medium text-primary-foreground transition-colors duration-150 hover:bg-brand-700"
          >
            Get started
          </Link>
        </div>

        <PublicMenu links={PUBLIC_NAV_LINKS} currentPath={currentPath} />
      </div>
    </header>
  )
}
