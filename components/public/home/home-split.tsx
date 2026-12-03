import Link from "next/link"

import { ArrowRight } from "@/components/ds/icons"
import { PublicSection } from "@/components/public/public-section"

import { HOME_ICONS } from "./home-icons"

import type { HomeBenefit } from "@/lib/public/home"

// One half of the page for each side of the marketplace.
//
// The shape is the same both times, mirrored: a photograph in a frame on one
// side, an eyebrow, a heading, three concrete benefits and one link on the other.
// The benefits are a list, not a row of cards, which is what the design system
// asks for: three facts are written as three lines with a mark each, and every
// line states a mechanism ("the commission is one field on the product form")
// rather than an adjective.
//
// The photographs are decorative and alt="": a photograph of a person is never
// presented as a customer or a user, so it carries no name and no quote, and
// nothing on the page depends on seeing it. Neither of these two is the
// photograph in the hero of /pricing, /for-vendors or /for-affiliates.

export interface HomeSplitProps {
  eyebrow: string
  heading: string
  description: string
  benefits: readonly HomeBenefit[]
  link: { label: string; href: string }
  photo: { src: string; width: number; height: number }
  /** The tinted ground for the vendors half; white for the affiliates half. */
  tone: "wash" | "page"
  /** True when the photograph sits on the right. */
  mirrored?: boolean
  id: string
  className?: string
}

export function HomeSplit({
  eyebrow,
  heading,
  description,
  benefits,
  link,
  photo,
  tone,
  mirrored = false,
  id,
  className,
}: HomeSplitProps) {
  return (
    <PublicSection id={id} tone={tone} className={className}>
      <div className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-14">
        <div
          className={`lg:col-span-5 ${mirrored ? "lg:order-2 lg:col-start-8" : "lg:order-1"}`}
        >
          <div className="mx-auto w-full max-w-[380px] overflow-hidden rounded-t-full rounded-b-2xl border border-border shadow-card lg:max-w-none">
            <img
              src={photo.src}
              alt=""
              width={photo.width}
              height={photo.height}
              loading="lazy"
              decoding="async"
              className="aspect-[4/5] h-full w-full object-cover"
            />
          </div>
        </div>

        <div className={`lg:col-span-6 ${mirrored ? "lg:order-1 lg:col-start-1" : "lg:order-2 lg:col-start-7"}`}>
          <p className="flex items-center gap-3 text-caption font-medium text-brand-600">
            <span aria-hidden="true" className="h-px w-8 bg-brand-500" />
            {eyebrow}
          </p>
          <h2 className="mt-3 text-h1 text-foreground lg:text-display-sm">{heading}</h2>
          <p className="mt-4 max-w-[46ch] text-body text-text-muted">{description}</p>

          <ul className="mt-8 space-y-5">
            {benefits.map((benefit) => {
              const Icon = HOME_ICONS[benefit.icon]

              return (
                <li key={benefit.title} className="flex gap-3">
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                    <Icon aria-hidden="true" size="md" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-dense font-medium text-foreground">{benefit.title}</p>
                    <p className="mt-0.5 text-small text-text-muted">{benefit.fact}</p>
                  </div>
                </li>
              )
            })}
          </ul>

          <Link
            href={link.href}
            className="focus-ring mt-8 inline-flex min-h-11 items-center gap-2 rounded-sm text-body font-medium text-brand-700 underline decoration-brand-500 decoration-2 underline-offset-4 transition-colors duration-150 hover:text-brand-600"
          >
            {link.label}
            <ArrowRight aria-hidden="true" size="sm" />
          </Link>
        </div>
      </div>
    </PublicSection>
  )
}
