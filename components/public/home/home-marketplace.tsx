import Link from "next/link"

import { ArrowRight } from "@/components/ds/icons"
import { ProductCard } from "@/components/marketplace/product-card"
import { PublicSection } from "@/components/public/public-section"
import { getPlainMarketplacePage } from "@/lib/marketplace/cached"
import { cardImage, cloudNameOrNull } from "@/lib/marketplace/images"
import type { MarketplaceItem } from "@/lib/marketplace/types"
import { logger } from "@/lib/logger"

// What is on sale right now, read through the query the marketplace page already
// uses.
//
// This is the one part of the home page that is not static: it reads the plain
// public listing, which is cached for five minutes in lib/marketplace/cached.ts
// and revalidated with the rest of the site, so the page stays a static render
// between revalidations and the strip cannot outlive the listing.
//
// Three rules, and each one is a decision:
//
//   * no new query. getPlainMarketplacePage is the same cached call /marketplace
//     makes, so the cards here cannot show a product the marketplace would hide.
//   * at most six. A home page is a doorway, not a catalogue; the marketplace is
//     one click away and shows all of them.
//   * no section at all when there is nothing to show. An empty grid with a
//     "no products yet" panel would be the first thing a visitor reads on the
//     front page of a marketplace, so an empty read renders nothing and the page
//     carries on. A failed read is logged once, structured, with no address and
//     no token in the line.
//
// Nothing is invented: the card is components/marketplace/product-card.tsx, the
// same component the listing uses, so the cover, title, vendor and price are the
// ones the public query returned.

const MAX_CARDS = 6

export async function HomeMarketplace() {
  let items: MarketplaceItem[] = []

  try {
    const page = await getPlainMarketplacePage()

    items = page === null ? [] : page.items.slice(0, MAX_CARDS)
  } catch {
    logger.warn("home_marketplace_unavailable", { reason: "read_failed" })
    items = []
  }

  if (items.length === 0) {
    return null
  }

  const cloudName = cloudNameOrNull()

  return (
    <PublicSection
      id="marketplace"
      className="section-rise"
      eyebrow="Marketplace"
      heading="Live in the marketplace"
      description="A few of the products on sale. The marketplace lists every one of them."
      action={
        <Link
          href="/marketplace"
          className="focus-ring inline-flex h-control-md items-center justify-center gap-2 rounded-control border border-border-control px-4 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-subtle"
        >
          Browse the marketplace
          <ArrowRight aria-hidden="true" size="sm" />
        </Link>
      }
    >
      <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={item.productId} className="h-full">
            <ProductCard item={item} image={cardImage(item.coverPublicId, cloudName)} />
          </li>
        ))}
      </ul>
    </PublicSection>
  )
}
