import Link from "next/link"
import type { ReactNode } from "react"

import { ArrowRight } from "@/components/ds/icons"

// The band that ends each page.
//
// One sentence, one primary action, one way back. It is the second dark surface
// on a page whose hero is also dark, which the design system's one-per-page rule
// would normally refuse; the owner's brief for these three pages asks for both,
// and the two are separated by several screens of white so neither is competing
// for the same glance.
//
// The same inverted button as the hero: white on dark, because a brand-600
// button on brand-900 is not enough of a step to be the one thing to press.

export function ClosingBand({
  heading,
  sentence,
  primary,
  secondary,
}: {
  heading: string
  sentence: ReactNode
  primary: { label: string; href: string }
  secondary: { label: string; href: string }
}) {
  return (
    <section className="bg-feature-gradient">
      <div className="mx-auto flex w-full max-w-public flex-col gap-8 px-6 py-16 lg:flex-row lg:items-center lg:justify-between lg:py-20">
        <div className="max-w-xl">
          <h2 className="text-h1 text-feature-foreground lg:text-display-sm">{heading}</h2>
          <p className="mt-3 text-body text-feature-foreground-muted">{sentence}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={primary.href}
            className="focus-ring inline-flex h-control-lg items-center justify-center gap-2 rounded-control bg-background px-5 text-body font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-offset-brand-900"
          >
            {primary.label}
            <ArrowRight aria-hidden="true" size="sm" />
          </Link>
          <Link
            href={secondary.href}
            className="focus-ring inline-flex h-control-lg items-center justify-center rounded-control border border-white/60 px-5 text-body font-medium text-feature-foreground transition-colors duration-150 hover:bg-white/10 focus-visible:ring-offset-brand-900"
          >
            {secondary.label}
          </Link>
        </div>
      </div>
    </section>
  )
}
