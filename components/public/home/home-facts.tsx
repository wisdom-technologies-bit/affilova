import { HOME_ICONS } from "./home-icons"

import { HOME_FACTS } from "@/lib/public/home"

// The facts strip: four things that are true of every order on the platform.
//
// It sits directly under the hero on white, because the hero is the claim and
// this is the evidence: a payment taken by Paystack, a file that has to pass a
// scan, a transfer to a saved bank account, a receipt the buyer keeps. Each tile
// is an icon disc, a one-line fact and the line that says where it happens.
//
// This is not the grid of generic icon cards the design system forbids: the four
// are a single strip, each is a disc and two lines with no card and no shadow,
// and each states a mechanism rather than a benefit.
//
// The icons are decorative, because the words carry the meaning: every one is
// aria-hidden and none is filled.

export function HomeFacts() {
  return (
    <section
      aria-label="What every order goes through"
      className="section-rise border-b border-border bg-background"
    >
      <ul className="mx-auto grid w-full max-w-public gap-x-8 gap-y-6 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4 lg:py-12">
        {HOME_FACTS.map((fact) => {
          const Icon = HOME_ICONS[fact.icon]

          return (
            <li key={fact.fact} className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                <Icon aria-hidden="true" size="md" />
              </span>
              <div className="min-w-0">
                <p className="text-dense font-medium text-foreground">{fact.fact}</p>
                <p className="mt-0.5 text-small text-text-muted">{fact.detail}</p>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
