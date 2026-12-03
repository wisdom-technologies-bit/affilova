import Link from "next/link"

import { ProductCard } from "@/components/marketplace/product-card"
import type { GridItem } from "@/components/marketplace/product-grid"
import { getPlainMarketplacePage } from "@/lib/marketplace/cached"
import { cardImage, cloudNameOrNull } from "@/lib/marketplace/images"
import type { MarketplacePage } from "@/lib/marketplace/types"
import { logger } from "@/lib/logger"

import { PublicSection } from "./public-section"

// The strip of real products on the home page.
//
// It reads the same public query /marketplace reads, through the same cache and
// the same five-minute window, and it renders the same card. Nothing here is
// invented: if the read fails or returns nothing, the section is not rendered at
// all, so a visitor never sees an empty shelf or a made-up product. The page
// renders either way, which is why the read is caught rather than thrown.
//
// Six is the most it will show. The listing answers a page of twelve, and a home
// page that repeats the whole marketplace is the marketplace, not a preview.
//
// The failure is logged as one structured line with a reason and nothing else:
// no addresses, no tokens, no product data.

/** How many products the strip shows. */
export const HOME_MARKETPLACE_LIMIT = 6

export interface MarketplaceStripDeps {
  read: () => Promise<MarketplacePage | null>
  cloudName: () => string
}

/**
 * Up to six cards, or null when there is nothing honest to show.
 *
 * The dependencies are injected so a test can drive a full page, an empty page
 * and a failed read without a database.
 */
export async function loadMarketplaceStrip(
  deps: Partial<MarketplaceStripDeps> = {},
): Promise<GridItem[] | null> {
  const read = deps.read ?? getPlainMarketplacePage
  const cloudName = deps.cloudName ?? cloudNameOrNull

  let page: MarketplacePage | null

  try {
    page = await read()
  } catch {
    logger.warn("home_marketplace_read_failed", { reason: "threw" })

    return null
  }

  if (page === null) {
    logger.warn("home_marketplace_read_failed", { reason: "unavailable" })

    return null
  }

  if (page.items.length === 0) {
    logger.warn("home_marketplace_empty", { reason: "no_live_products" })

    return null
  }

  const cloud = cloudName()

  return page.items.slice(0, HOME_MARKETPLACE_LIMIT).map((item) => {
    const image = cardImage(item.coverPublicId, cloud)

    return {
      item,
      image:
        image === null
          ? null
          : // A card in a strip is narrower than a card in the grid.
            { ...image, sizes: "(min-width: 1024px) 320px, 78vw" },
    }
  })
}

/** The strip itself. Pure: it renders what it is given and nothing else. */
export function MarketplaceStrip({ items }: { items: readonly GridItem[] }) {
  const shown = items.slice(0, HOME_MARKETPLACE_LIMIT)

  return (
    <PublicSection
      id="marketplace"
      eyebrow="Live now"
      heading="In the marketplace today"
      description="Products from vendors on Affilova, at the price and commission each one states."
      action={
        <Link
          href="/marketplace"
          className="focus-ring inline-flex h-control-md items-center justify-center rounded-control border border-border-control bg-background px-4 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted"
        >
          Browse the marketplace
        </Link>
      }
    >
      {/* A snap row on a phone, a grid from 1024px up. Plain overflow: no mask,
          no fade at the edges, so the next card is visible and says "scroll". */}
      <ul
        tabIndex={0}
        aria-label="Products in the marketplace"
        className="focus-ring -mx-6 flex snap-x snap-mandatory gap-4 overflow-x-auto px-6 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-6 lg:overflow-visible lg:px-0"
      >
        {shown.map((entry, index) => (
          <li key={entry.item.productId} className="w-[78vw] shrink-0 snap-start sm:w-[45%] lg:w-auto">
            <ProductCard item={entry.item} image={entry.image} priority={index === 0} />
          </li>
        ))}
      </ul>
    </PublicSection>
  )
}

/** The section as the page uses it: nothing when there is nothing to show. */
export async function HomeMarketplace() {
  const items = await loadMarketplaceStrip()

  if (items === null) {
    return null
  }

  return <MarketplaceStrip items={items} />
}
