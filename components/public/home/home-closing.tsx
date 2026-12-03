import Link from "next/link"

import { ArrowRight } from "@/components/ds/icons"

import { HOME_CLOSING } from "@/lib/public/home"

// The band that ends the page: the feature gradient, a photograph on one side,
// one heading, one sentence and two ways in.
//
// It is the second dark surface on the page, and the design system allows one per
// page. The hero is the first, and several screens of white sit between them, so
// the two are not competing for the same glance; the page needs a close, and a
// white close on a page that began dark reads as an afterthought.
//
// The buttons are inverted for the same reason as in the hero: a brand-600 button
// on brand-900 is not enough of a step to be the one thing to press, and a white
// button with dark text is 12:1.
//
// The photograph is decorative (alt=""), it is not used anywhere else on this
// page, and it is lazy because it is the last thing on the page.

export function HomeClosing({
  photo,
}: {
  photo: { src: string; width: number; height: number }
}) {
  return (
    <section className="section-rise bg-feature-gradient">
      <div className="mx-auto grid w-full max-w-public gap-10 px-6 py-16 lg:grid-cols-12 lg:items-center lg:gap-12 lg:py-20">
        <div className="lg:col-span-7">
          <h2 className="max-w-[18ch] text-h1 text-feature-foreground lg:text-display-sm">
            {HOME_CLOSING.heading}
          </h2>
          <p className="mt-3 max-w-[46ch] text-body text-feature-foreground-muted">
            {HOME_CLOSING.sentence}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href={HOME_CLOSING.primary.href}
              className="focus-ring inline-flex h-control-lg items-center justify-center gap-2 rounded-control bg-background px-5 text-body font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-offset-brand-900"
            >
              {HOME_CLOSING.primary.label}
              <ArrowRight aria-hidden="true" size="sm" />
            </Link>
            <Link
              href={HOME_CLOSING.secondary.href}
              className="focus-ring inline-flex h-control-lg items-center justify-center rounded-control border border-white/60 px-5 text-body font-medium text-feature-foreground transition-colors duration-150 hover:bg-white/10 focus-visible:ring-offset-brand-900"
            >
              {HOME_CLOSING.secondary.label}
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="overflow-hidden rounded-2xl border border-white/15 shadow-overlay">
            <img
              src={photo.src}
              alt=""
              width={photo.width}
              height={photo.height}
              loading="lazy"
              decoding="async"
              className="aspect-[16/10] h-full w-full object-cover"
            />
          </div>
        </div>
      </div>
    </section>
  )
}
