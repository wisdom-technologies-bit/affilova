import Link from "next/link"

import { ArrowRight, type IconComponent } from "@/components/ds/icons"

// The two split sections: one for the people who sell, one for the people who
// promote, mirrored.
//
// The photograph is on the left for vendors and on the right for affiliates, so
// the two read as a pair rather than as the same section twice. Each is one of
// the three photographs a page is allowed, decorative (alt=""), in the arch or
// the rounded frame the design system names, with no name, quote or role
// attached: it is a picture of a place to work, not of a customer.
//
// Each benefit is an icon disc, a short claim and the fact that makes it true.
// The claims come from lib/site-config.ts or from the catalog's own rules, and
// docs/public-claims.md holds the line for each one.

export interface SplitBenefit {
  icon: IconComponent
  title: string
  fact: string
}

export interface HomeSplitProps {
  id: string
  tone: "page" | "wash"
  eyebrow: string
  heading: string
  description: string
  benefits: readonly SplitBenefit[]
  link: { label: string; href: string }
  photo: { src: string; width: number; height: number }
  /** Which side the photograph sits on from 1024px up. */
  photoSide: "left" | "right"
  /** The arch the auth panel uses, or the plain rounded frame. */
  frame: "arch" | "rounded"
}

export function HomeSplit({
  id,
  tone,
  eyebrow,
  heading,
  description,
  benefits,
  link,
  photo,
  photoSide,
  frame,
}: HomeSplitProps) {
  const frameClass =
    frame === "arch"
      ? "rounded-t-full rounded-b-2xl"
      : "rounded-2xl"

  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className={`${tone === "wash" ? "bg-wash-gradient" : "bg-background"} scroll-mt-24 py-16 lg:py-24`}
    >
      <div className="mx-auto grid w-full max-w-public items-center gap-10 px-6 lg:grid-cols-12 lg:gap-16">
        <div className={`lg:col-span-5 ${photoSide === "right" ? "lg:order-2" : ""}`}>
          <div className="mx-auto w-full max-w-[300px] lg:max-w-none">
            <div className={`overflow-hidden border border-border ${frameClass} shadow-overlay`}>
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
        </div>

        <div className={`lg:col-span-7 ${photoSide === "right" ? "lg:order-1" : ""}`}>
          <p className="flex items-center gap-3 text-caption font-medium text-brand-600">
            <span aria-hidden="true" className="h-px w-8 bg-brand-500" />
            {eyebrow}
          </p>

          <h2 id={`${id}-heading`} className="mt-3 text-h1 text-foreground lg:text-display-sm">
            {heading}
          </h2>

          <p className="mt-4 max-w-xl text-body text-text-muted">{description}</p>

          <ul className="mt-8 space-y-5">
            {benefits.map((benefit) => (
              <li key={benefit.title} className="flex gap-4">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                  <benefit.icon aria-hidden="true" size="md" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-h3 text-foreground">{benefit.title}</h3>
                  <p className="mt-1 text-dense text-text-muted">{benefit.fact}</p>
                </div>
              </li>
            ))}
          </ul>

          <Link
            href={link.href}
            className="focus-ring mt-8 inline-flex h-control-md items-center gap-2 rounded-sm text-dense font-medium text-brand-700 underline decoration-brand-500 decoration-2 underline-offset-4 transition-colors duration-150 hover:text-brand-600"
          >
            {link.label}
            <ArrowRight aria-hidden="true" size="sm" />
          </Link>
        </div>
      </div>
    </section>
  )
}
