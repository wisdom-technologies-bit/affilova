// The one piece of structured data these pages emit, and the guard on it.
//
// FAQPage is worth having only when it says exactly what the page says: a
// question the page does not answer, or an answer worded differently, is what
// gets a site's rich results removed. So the JSON is built from the same array
// the accordion renders, and the `<` is escaped so an answer can never close the
// script tag it sits in.
//
// Nothing else is marked up. There is no Organization, Product, Review or
// AggregateRating block here, because none of them would describe something the
// page can prove.

import type { FaqItem } from "./faq"

export interface FaqPageJsonLd {
  "@context": "https://schema.org"
  "@type": "FAQPage"
  mainEntity: {
    "@type": "Question"
    name: string
    acceptedAnswer: { "@type": "Answer"; text: string }
  }[]
}

export function faqPageJsonLd(items: readonly FaqItem[]): FaqPageJsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  }
}

/** The JSON as a string that is safe inside a script element. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c")
}
