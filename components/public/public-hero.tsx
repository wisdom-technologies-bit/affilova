import Link from "next/link"
import type { ReactNode } from "react"

import { ArrowRight } from "@/components/ds/icons"

// The hero the three public pages share.
//
// The dark surface is the feature gradient token, the same one the auth panel
// uses: one hue, two steps, no glow and no blob behind it. Text on it is white or
// white at 85 percent, both measured against brand-900, the darkest stop, in
// lib/design/contrast.test.ts.
//
// The two actions are inverted on this surface on purpose. A brand-600 button on
// brand-900 is only 2.5:1 at its edge, which is not enough for the one control a
// person is looking for; a white button with a dark label is 12:1 and reads as
// the primary action without a second colour being invented. The green button
// returns as soon as the page is back on white.
//
// The photographs are the arch and the overlapping cut-out the auth panel uses,
// at most two per page, both decorative (alt="") and both lazy: a lazy image
// inside a display:none box is never requested, so a phone fetches neither. The
// first one is in the viewport on a desktop, so it loads immediately at high
// priority, which is what makes it the LCP image without forcing an eager fetch
// on a phone.
//
// Every image states its intrinsic size, so the frame is reserved before the file
// arrives and the heading never moves.

export interface HeroAction {
  label: string
  href: string
}

export interface HeroPhoto {
  src: string
  width: number
  height: number
}

export interface PublicHeroProps {
  eyebrow: string
  title: string
  support: ReactNode
  primary: HeroAction
  secondary?: HeroAction
  photos: readonly [HeroPhoto, HeroPhoto]
  /** Anything that belongs beside the actions: a small note, a figure. */
  footnote?: ReactNode
}

export function PublicHero({
  eyebrow,
  title,
  support,
  primary,
  secondary,
  photos,
  footnote,
}: PublicHeroProps) {
  const [main, cutout] = photos

  return (
    <section className="bg-feature-gradient">
      <div className="mx-auto grid w-full max-w-public gap-12 px-6 py-16 lg:grid-cols-12 lg:items-center lg:gap-8 lg:py-24">
        <div className="lg:col-span-7">
          <p className="flex items-center gap-3 text-caption font-medium text-feature-foreground-muted">
            <span aria-hidden="true" className="h-px w-8 bg-brand-500" />
            {eyebrow}
          </p>

          <h1 className="mt-4 max-w-[18ch] text-display-sm text-feature-foreground lg:text-display">
            {title}
          </h1>

          <div className="mt-5 max-w-xl text-body text-feature-foreground-muted">{support}</div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href={primary.href}
              className="focus-ring inline-flex h-control-lg items-center justify-center gap-2 rounded-control bg-background px-5 text-body font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-offset-brand-900"
            >
              {primary.label}
              <ArrowRight aria-hidden="true" size="sm" />
            </Link>

            {secondary === undefined ? null : (
              <Link
                href={secondary.href}
                className="focus-ring inline-flex h-control-lg items-center justify-center rounded-control border border-white/60 px-5 text-body font-medium text-feature-foreground transition-colors duration-150 hover:bg-white/10 focus-visible:ring-offset-brand-900"
              >
                {secondary.label}
              </Link>
            )}
          </div>

          {footnote === undefined ? null : (
            <div className="mt-6 text-small text-feature-foreground-muted">{footnote}</div>
          )}
        </div>

        {/* The composition. Hidden below 1024px, where a phone has no room for it
            and the copy is the whole page. */}
        <div className="hidden justify-end lg:col-span-5 lg:flex">
          <div className="relative flex items-end">
            <div className="h-[420px] w-[280px] overflow-hidden rounded-t-full rounded-b-2xl border border-white/15 shadow-overlay">
              <img
                src={main.src}
                alt=""
                width={main.width}
                height={main.height}
                loading="lazy"
                fetchPriority="high"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="-ml-14 mb-8 h-[220px] w-[176px] overflow-hidden rounded-2xl ring-4 ring-brand-900 shadow-overlay">
              <img
                src={cutout.src}
                alt=""
                width={cutout.width}
                height={cutout.height}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
