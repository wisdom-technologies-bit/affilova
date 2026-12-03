import Link from "next/link"

import { ArrowRight, CreditCard, Shield } from "@/components/ds/icons"

import { HOME_HERO } from "@/lib/public/home"

// The home hero: the dark surface, the product itself, and one photograph.
//
// Three decisions worth stating, because each one is a rule and not a taste:
//
//   * The screenshot is the thing being sold, so it is the first image on the
//     page and it is not lazy. It is the LCP element on a phone, so it carries
//     explicit dimensions (nothing shifts while it arrives), `fetchPriority`
//     high, and a two-width srcSet with a `sizes` that matches the column it
//     occupies: a 390px phone fetches the 640px file, a desktop the 1200px one.
//   * The arch photograph is the device the auth panel and the three public
//     heroes already use, and it is decorative: alt="", and it is a different
//     photograph from the one on /pricing, /for-vendors or /for-affiliates.
//   * The two chips state facts that are true of the build, not of the market:
//     payments run through Paystack, and a file has to pass the security scan.
//     Neither is a rating, a count or a promise.
//
// The type is fluid rather than stepped, which is the one place this page departs
// from the fixed scale: 40px at 390 and 56px at 1280, with a tight tracking. The
// design system's gradient, shadow, radius and tint tokens are all still tokens.

export function HomeHero() {
  return (
    <section className="bg-feature-gradient">
      <div className="mx-auto grid w-full max-w-public gap-14 px-6 py-16 lg:grid-cols-12 lg:items-center lg:gap-10 lg:py-24">
        <div className="lg:col-span-6">
          <p className="flex items-center gap-3 text-caption font-medium text-feature-foreground-muted">
            <span aria-hidden="true" className="h-px w-8 bg-brand-500" />
            {HOME_HERO.eyebrow}
          </p>

          <h1 className="mt-5 max-w-[19ch] text-[clamp(40px,4.4vw,56px)] font-semibold leading-[1.06] tracking-[-0.03em] text-feature-foreground">
            {HOME_HERO.title}
          </h1>

          <p className="mt-6 max-w-[46ch] text-body text-feature-foreground-muted lg:text-[17px] lg:leading-[26px]">
            {HOME_HERO.support}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href={HOME_HERO.primary.href}
              className="focus-ring inline-flex h-control-lg items-center justify-center gap-2 rounded-control bg-background px-5 text-body font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-offset-brand-900"
            >
              {HOME_HERO.primary.label}
              <ArrowRight aria-hidden="true" size="sm" />
            </Link>
            <Link
              href={HOME_HERO.secondary.href}
              className="focus-ring inline-flex h-control-lg items-center justify-center rounded-control border border-white/60 px-5 text-body font-medium text-feature-foreground transition-colors duration-150 hover:bg-white/10 focus-visible:ring-offset-brand-900"
            >
              {HOME_HERO.secondary.label}
            </Link>
          </div>

          <p className="mt-6 max-w-[46ch] text-small text-feature-foreground-muted">
            {HOME_HERO.footnote}
          </p>
        </div>

        {/* The composition. On a phone it is the screenshot, cropped to its top
            part, with the photograph reduced to a small disc in the corner. */}
        <div className="lg:col-span-6">
          <div className="relative">
            <figure className="m-0">
              <div className="overflow-hidden rounded-2xl border border-white/15 bg-background shadow-overlay">
                <div aria-hidden="true" className="flex items-center gap-1.5 border-b border-border px-4 py-2.5">
                  <span className="h-2 w-2 rounded-full bg-border-strong" />
                  <span className="h-2 w-2 rounded-full bg-border-strong" />
                  <span className="h-2 w-2 rounded-full bg-border-strong" />
                </div>
                <div className="aspect-[16/12] overflow-hidden sm:aspect-[16/10]">
                  <img
                    src="/images/product/merchant-overview-top-1200.webp"
                    srcSet="/images/product/merchant-overview-top-640.webp 640w, /images/product/merchant-overview-top-1200.webp 1200w"
                    sizes="(min-width: 1200px) 560px, (min-width: 1024px) 46vw, 92vw"
                    width={1200}
                    height={750}
                    alt="The vendor overview: sales, commission and the products behind them."
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    className="h-full w-full object-cover object-top"
                  />
                </div>
              </div>
              <figcaption className="mt-3 text-caption text-feature-foreground-muted">
                Example data
              </figcaption>
            </figure>

            {/* The arch photograph, on a wide screen only: at 390 it becomes the
                small disc below, so the screenshot keeps the width. */}
            <div
              aria-hidden="true"
              className="absolute -bottom-8 -left-10 hidden h-[210px] w-[150px] overflow-hidden rounded-t-full rounded-b-2xl border border-white/15 shadow-overlay lg:block"
            >
              <img
                src="/images/photography/dashboard-promo.jpg"
                alt=""
                width={1280}
                height={720}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>

            <div
              aria-hidden="true"
              className="absolute -bottom-5 -right-3 h-16 w-16 overflow-hidden rounded-full border border-white/15 shadow-overlay lg:hidden"
            >
              <img
                src="/images/photography/dashboard-promo.jpg"
                alt=""
                width={1280}
                height={720}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
          </div>

          <ul className="mt-8 flex flex-wrap gap-2">
            <li className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-caption text-feature-foreground">
              <CreditCard aria-hidden="true" size="sm" />
              {HOME_HERO.chips[0]}
            </li>
            <li className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-caption text-feature-foreground">
              <Shield aria-hidden="true" size="sm" />
              {HOME_HERO.chips[1]}
            </li>
          </ul>
        </div>
      </div>
    </section>
  )
}
