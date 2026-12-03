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

// The site's own identity, for the front page only.
//
// Two blocks, and only the fields this repository can prove: the name, the URL
// the page was served from, the logo file it ships, and the support address from
// lib/site-config.ts. There is no SearchAction, because a site search is a
// marketplace query rather than a search over the whole site, and marking one up
// as the other is how a rich result ends up pointing at nothing.
//
// There is no aggregateRating, no Review and no address block: a rating would be
// invented, and the registered address belongs on the legal pages and the
// receipts, not in a search engine's copy of the front page.

export interface OrganizationJsonLd {
  "@context": "https://schema.org"
  "@type": "Organization"
  name: string
  url: string
  logo: string
  email?: string
}

export interface WebSiteJsonLd {
  "@context": "https://schema.org"
  "@type": "WebSite"
  name: string
  url: string
}

export function organizationJsonLd(input: {
  name: string
  url: string
  logoUrl: string
  email: string
}): OrganizationJsonLd {
  const block: OrganizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: input.name,
    url: input.url,
    logo: input.logoUrl,
  }

  if (input.email.trim() !== "") {
    block.email = input.email.trim()
  }

  return block
}

export function webSiteJsonLd(input: { name: string; url: string }): WebSiteJsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: input.name,
    url: input.url,
  }
}

/**
 * The three blocks the front page emits, built in one place.
 *
 * A route file can only export the things Next knows about, so the JSON is
 * assembled here and the page only turns it into script tags. That also makes it
 * testable: tests/public-home.test.ts reads these objects and compares them with
 * the visible page, rather than parsing a second copy out of the markup.
 */
export interface HomeJsonLd {
  /** Organization and WebSite, as one @graph-style array in one script element. */
  identity: [OrganizationJsonLd, WebSiteJsonLd]
  faq: FaqPageJsonLd
}

export function homeJsonLd(input: {
  url: string
  logoUrl: string
  email: string
  faq: readonly FaqItem[]
}): HomeJsonLd {
  return {
    identity: [
      organizationJsonLd({ name: "Affilova", url: input.url, logoUrl: input.logoUrl, email: input.email }),
      webSiteJsonLd({ name: "Affilova", url: input.url }),
    ],
    faq: faqPageJsonLd(input.faq),
  }
}
