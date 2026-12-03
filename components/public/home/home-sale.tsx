import Link from "next/link"

import { StackedShareBar } from "@/components/charts/stacked-share-bar"
import { ArrowRight } from "@/components/ds/icons"
import { PublicSection } from "@/components/public/public-section"

import { homeSaleExample } from "@/lib/public/home"

// Where one sale goes: a picture of the arithmetic, rendered on the server.
//
// Nothing here is typed. The price and the commission are DEFAULT_SCENARIO, the
// three amounts come from computeSplit, and the percentages come from the stacked
// share bar, which is the same component the pricing calculator uses. Change the
// platform fee and this section changes with it.
//
// It is a static illustration, so it ships no JavaScript at all: the bar, the
// legend and the sentence are in the HTML. It is labelled an example, because a
// split of a chosen price is arithmetic rather than a forecast.

export function HomeSale() {
  const sale = homeSaleExample()

  return (
    <PublicSection
      id="where-a-sale-goes"
      tone="subtle"
      eyebrow="One sale"
      heading="Where the money goes"
      description={sale.description}
      className="section-rise"
    >
      <div className="grid gap-8 lg:grid-cols-12 lg:items-start lg:gap-12">
        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-border bg-background p-6 shadow-card">
            <p className="text-caption font-medium uppercase tracking-wide text-text-subtle">Example</p>
            <p className="mt-1 text-h3 text-foreground">
              One sale at {sale.priceLabel}, with the commission at {sale.commissionPercent}%
            </p>

            <StackedShareBar className="mt-6" parts={sale.parts} ariaLabel={sale.ariaLabel} />
          </div>
        </div>

        <div className="lg:col-span-5">
          <p className="text-body text-text-muted">{sale.sentence}</p>
          <p className="mt-4 text-dense text-text-muted">
            Commission comes out of the price rather than being added to it, so the three parts always
            add up to what the buyer paid. Amounts are shown before any applicable taxes.
          </p>

          <Link
            href="/pricing#calculator"
            className="focus-ring mt-6 inline-flex min-h-11 items-center gap-2 rounded-sm text-body font-medium text-brand-700 underline decoration-brand-500 decoration-2 underline-offset-4 transition-colors duration-150 hover:text-brand-600"
          >
            Try your own numbers
            <ArrowRight aria-hidden="true" size="sm" />
          </Link>
        </div>
      </div>
    </PublicSection>
  )
}
