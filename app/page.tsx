import type { Metadata } from "next"

import { HomeMarketplace } from "@/components/public/home/home-marketplace"
import { HomeSections } from "@/components/public/home/home-sections"
import { PublicShell } from "@/components/public/public-shell"
import { appUrl } from "@/lib/identity/app-urls"
import { HOME_FAQ } from "@/lib/public/home"
import { publicPageMetadata } from "@/lib/public/metadata"
import { homeJsonLd, jsonLdScript } from "@/lib/public/structured-data"
import { LEGAL } from "@/lib/site-config"

// The front page.
//
// Every section is a server component. The page ships two client islands in
// total: the menu in the header, which needs a keyboard, and the FAQ accordion,
// which needs an open state. There is no scroll library, no carousel and no chart
// that moves, because none of those would tell a reader anything the sentences do
// not already say.
//
// It is a static page that is revalidated, not a page rendered per request. The
// only part that reads a database is the marketplace strip, and it reads through
// the cached public listing (lib/marketplace/cached.ts), so the page is served
// from the CDN between revalidations. A failed read removes that section; it never
// fails the page.
//
// Every factual sentence is registered in docs/public-claims.md with the file and
// line behind it, and tests/public-home.test.ts fails if one of them is missing
// from that register.

export const revalidate = 300

const TITLE = "Affilova: sell digital products, pay affiliates when they sell"
const DESCRIPTION =
  "A marketplace for digital products in Nigeria. Vendors list a product and set the commission, affiliates share a tracked link, and each sale splits at payment."

export async function generateMetadata(): Promise<Metadata> {
  return publicPageMetadata({
    path: "/",
    title: TITLE,
    description: DESCRIPTION,
    ogDescription:
      "Vendors list a digital product and set the commission. Affiliates share a tracked link and earn it when a sale is paid.",
  })
}

export default function HomePage() {
  const url = appUrl("public", "/")
  const jsonLd = homeJsonLd({
    url,
    logoUrl: appUrl("public", "/icon-512.png"),
    email: LEGAL.supportEmail,
    faq: HOME_FAQ,
  })

  return (
    <PublicShell currentPath="/">
      <script
        type="application/ld+json"
        // Only fields this repository can prove: the name, the URL the page is
        // served from, the logo file it ships, and the support address from
        // lib/site-config.ts. No rating, no review, no search action.
        dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd.identity) }}
      />
      <script
        type="application/ld+json"
        // The same strings the accordion renders, so the markup cannot drift from
        // the page. `<` is escaped by jsonLdScript.
        dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd.faq) }}
      />

      <HomeSections marketplace={<HomeMarketplace />} />
    </PublicShell>
  )
}
