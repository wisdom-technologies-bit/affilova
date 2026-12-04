import Link from "next/link"

import { CreditCard, Receipt } from "@/components/ds/icons"

import { ProductFrame } from "./product-frame"

// The home page's hero: the one screen a person decides on.
//
// It is the dark feature surface, the same token the auth panel and the other
// public pages use, and it holds four things in one order: what this is, what it
// does in one sentence, the two ways in, and the product itself.
//
// The two actions are inverted on this surface on purpose. A brand-600 button on
// brand-900 is only 2.5:1 at its edge, which is not enough for the one control a
// person is looking for; a white button with a dark label is 12:1.
//
// The screenshot is the page's largest contentful paint, so it is not lazy: it
// loads eagerly at high priority, states its intrinsic size, and carries a
// `sizes` that matches the column it sits in, so the browser does not download a
// 960px file for a 520px slot. On a phone it is cropped to its top, which is
// where a dashboard puts the numbers, and the photograph beside it shrinks to a
// pill so the copy still leads.
//
// The photograph is decorative: alt="", no name, no quote, no role. It sits in
// the arch frame the auth panel uses, overlapping the screenshot's lower corner,
// with a 4px ring in the panel colour so the overlap reads as a composition.
//
// The two chips under the frame are facts, not badges: payments run through
// Paystack, and every order gets a receipt. Both are in docs/public-claims.md
// with the file that proves them.

export interface HomeHeroProps {
  eyebrow: string
  title: string
  support: string
  primary: { label: string; href: string }
  secondary: { label: string; href: string }
  footnote: string
  screenshot: { src: string; width: number; height: number; alt: string }
  photo: { src: string; width: number; height: number }
  chips: readonly { icon: "card" | "receipt"; label: string }[]
}

const CHIP_ICON = { card: CreditCard, receipt: Receipt } as const

export function HomeHero({
  eyebrow,
  title,
  support,
  primary,
  secondary,
  footnote,
  screenshot,
  photo,
  chips,
}: HomeHeroProps) {
  return (
    <section className="bg-feature-gradient">
      <div className="mx-auto grid w-full max-w-public gap-12 px-6 py-14 lg:grid-cols-12 lg:items-center lg:gap-10 lg:py-24">
        <div className="lg:col-span-6">
          <p className="flex items-center gap-3 text-caption font-medium text-feature-foreground-muted">
            <span aria-hidden="true" className="h-px w-8 bg-brand-500" />
            {eyebrow}
          </p>

          <h1 className="text-hero mt-4 max-w-[17ch] text-feature-foreground">{title}</h1>

          <p className="mt-5 max-w-lg text-body text-feature-foreground-muted">{support}</p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href={primary.href}
              className="focus-ring inline-flex h-control-lg items-center justify-center rounded-control bg-background px-5 text-body font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-offset-brand-900"
            >
              {primary.label}
            </Link>
            <Link
              href={secondary.href}
              className="focus-ring inline-flex h-control-lg items-center justify-center rounded-control border border-white/60 px-5 text-body font-medium text-feature-foreground transition-colors duration-150 hover:bg-white/10 focus-visible:ring-offset-brand-900"
            >
              {secondary.label}
            </Link>
          </div>

          <p className="mt-5 text-small text-feature-foreground-muted">{footnote}</p>
        </div>

        {/* The product, and the photograph that says a person is behind it. */}
        <div className="relative lg:col-span-6">
          <ProductFrame
            src={screenshot.src}
            width={screenshot.width}
            height={screenshot.height}
            alt={screenshot.alt}
            priority
            sizes="(min-width: 1280px) 560px, (min-width: 1024px) 46vw, 92vw"
            imageClassName="block h-auto w-full max-h-[260px] object-cover object-top sm:max-h-none sm:object-contain"
            className="lg:ml-6"
          />

          <div className="absolute -bottom-6 -left-1 w-20 overflow-hidden rounded-t-full rounded-b-2xl ring-4 ring-brand-900 shadow-overlay sm:-bottom-8 sm:left-0 sm:w-28 lg:-bottom-10 lg:-left-4 lg:w-36">
            <img
              src={photo.src}
              alt=""
              width={photo.width}
              height={photo.height}
              loading="lazy"
              decoding="async"
              className="aspect-[3/4] h-full w-full object-cover"
            />
          </div>

          <ul className="mt-10 flex flex-wrap gap-2 pl-24 sm:pl-32 lg:mt-12 lg:pl-40">
            {chips.map((chip) => {
              const Icon = CHIP_ICON[chip.icon]

              return (
                <li
                  key={chip.label}
                  className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-caption text-feature-foreground"
                >
                  <Icon aria-hidden="true" size="sm" className="text-brand-100" />
                  {chip.label}
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </section>
  )
}
