// The structured data these pages emit, and the guards on it.
//
// FAQPage is worth having only when it says exactly what the page says: a
// question the page does not answer, or an answer worded differently, is what
// gets a site's rich results removed. So the JSON is built from the same array
// the accordion renders, and the `<` is escaped so an answer can never close the
// script tag it sits in.
//
// The home page adds Organization and WebSite, and both carry only fields this
// repository can prove: the name, the public address, the logo file that exists
// in public/brand, and the support address in lib/site-config.ts. There is no
// SearchAction, because the only search is the marketplace's own filter, which
// is a listing with a query rather than a site search; there is no sameAs, no
// founding date, no address block and no aggregate rating, because none of them
// is known here.

import { appUrl } from "@/lib/identity/app-urls"
import { LEGAL } from "@/lib/site-config"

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

export interface OrganizationJsonLd {
  "@context": "https://schema.org"
  "@type": "Organization"
  name: string
  url: string
  logo: string
  email?: string
}

/** The company, with the four fields the site can prove. */
export function organizationJsonLd(): OrganizationJsonLd {
  const site = appUrl("public", "/")
  const email = LEGAL.supportEmail.trim()

  const data: OrganizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Affilova",
    url: site,
    logo: `${site}brand/affilova-icon.svg`,
  }

  if (email !== "") {
    data.email = email
  }

  return data
}

export interface WebSiteJsonLd {
  "@context": "https://schema.org"
  "@type": "WebSite"
  name: string
  url: string
}

export function webSiteJsonLd(): WebSiteJsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Affilova",
    url: appUrl("public", "/"),
  }
}

/** The JSON as a string that is safe inside a script element. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c")
}
