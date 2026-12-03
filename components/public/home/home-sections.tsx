import type { ReactNode } from "react"

import { FaqAccordion } from "@/components/public/faq-accordion"
import { PublicSection } from "@/components/public/public-section"

import { HomeCareful } from "./home-careful"
import { HomeClosing } from "./home-closing"
import { HomeFacts } from "./home-facts"
import { HomeHero } from "./home-hero"
import { HomeSale } from "./home-sale"
import { HomeSplit } from "./home-split"
import { HomeSteps } from "./home-steps"

import { HOME_AFFILIATES, HOME_FAQ, HOME_VENDORS } from "@/lib/public/home"
import { LEGAL } from "@/lib/site-config"

// The body of the front page, in the order a stranger asks the questions.
//
// The marketplace strip is passed in rather than rendered here, because it is the
// only part of the page that awaits a database read and this component is the
// part a test can render without one. The page passes the strip; a test passes
// null and gets every other section, in the same order.
//
// Every section below the hero carries `section-rise`, which is a CSS-only
// entrance declared inside a `prefers-reduced-motion: no-preference` block in
// app/globals.css: 12px up and faded in, transform and opacity only, so it cannot
// move the layout. Under reduced motion the class does nothing at all.

export function HomeSections({ marketplace }: { marketplace: ReactNode }) {
  return (
    <>
      <HomeHero />
      <HomeFacts />
      <HomeSteps />

      <HomeSplit
        id="for-vendors"
        eyebrow={HOME_VENDORS.eyebrow}
        heading={HOME_VENDORS.heading}
        description={HOME_VENDORS.description}
        benefits={HOME_VENDORS.benefits}
        link={HOME_VENDORS.link}
        tone="wash"
        className="section-rise"
        photo={{ src: "/images/photography/shop-interior.jpg", width: 1200, height: 800 }}
      />

      <HomeSplit
        id="for-affiliates"
        eyebrow={HOME_AFFILIATES.eyebrow}
        heading={HOME_AFFILIATES.heading}
        description={HOME_AFFILIATES.description}
        benefits={HOME_AFFILIATES.benefits}
        link={HOME_AFFILIATES.link}
        tone="page"
        mirrored
        className="section-rise"
        photo={{ src: "/images/photography/recording-studio.jpg", width: 1200, height: 792 }}
      />

      <HomeSale />

      {marketplace}

      <HomeCareful />

      <PublicSection
        id="questions"
        tone="subtle"
        eyebrow="Questions"
        heading="The things people ask first"
        description="Eight answers this page can give from the code it describes."
        className="section-rise"
      >
        <div className="max-w-3xl">
          <FaqAccordion items={HOME_FAQ} idPrefix="home-faq" />
        </div>
        <p className="mt-6 text-dense text-text-muted">
          Something this page does not cover?{" "}
          <a
            href={`mailto:${LEGAL.supportEmail}`}
            className="focus-ring rounded-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-600"
          >
            Send the question to {LEGAL.supportEmail}
          </a>
          .
        </p>
      </PublicSection>

      <HomeClosing photo={{ src: "/images/photography/tablet-reading.jpg", width: 1200, height: 675 }} />
    </>
  )
}
