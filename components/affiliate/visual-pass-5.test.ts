import { readFileSync } from "node:fs"
import { join } from "node:path"

import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MarketplaceResults } from "./marketplace-browser"
import {
  CategoryPlaceholder,
  MarketplaceCard,
  MarketplaceCardSkeleton,
} from "./marketplace-card"
import {
  CATEGORY_TINTS,
  CATEGORY_VISUALS,
  categoryTintClasses,
  categoryVisual,
  tintIndexFor,
} from "./category-visual"
import type { MarketplaceItem } from "@/lib/affiliate/read-types"

// The rules this pass added, as tests.
//
// Four things are protected here, and each one is a statement the design system
// makes rather than a snapshot of today's markup:
//
//  1. A product with no cover is drawn by its category, and every category the
//     catalogue seeds has a mark and a tint of its own.
//  2. The commission is one typographic line, not a chip inside a tinted box.
//  3. The price and the access chip share a row, price left and chip right.
//  4. An empty grid says which empty it is: a filter that matched nothing, or a
//     marketplace with nothing live in it.

beforeEach(() => {
  for (const [key, value] of Object.entries({
    NEXT_PUBLIC_APP_ENV: "production",
    NEXT_PUBLIC_APP_URL: "https://affilova.example.com",
    NEXT_PUBLIC_HOST_PUBLIC: "affilova.vercel.app",
    NEXT_PUBLIC_HOST_AFFILIATE: "affiliates.affilova.vercel.app",
    NEXT_PUBLIC_HOST_MERCHANT: "merchants.affilova.vercel.app",
    NEXT_PUBLIC_HOST_ACCOUNT: "account.affilova.vercel.app",
    NEXT_PUBLIC_HOST_ADMIN: "admin.affilova.vercel.app",
    NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    NEXT_PUBLIC_COOKIE_DOMAIN: "",
  })) {
    process.env[key] = value
  }
})

function html(node: ReactElement): string {
  return renderToStaticMarkup(node)
}

/** The words on a page, with the tags taken out. */
function text(markup: string): string {
  return markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")
}

const ITEM: MarketplaceItem = {
  productId: "44444444-4444-4444-8444-444444444401",
  slug: "calm-notebook",
  title: "The Calm Notebook",
  shortDescription: "A lay-flat notebook for people who think on paper.",
  coverPublicId: null,
  vendorName: "Ada Press",
  categorySlug: "ebooks",
  priceKobo: 850_000,
  commissionBps: 2_500,
  affiliateApproval: "open",
  myAccess: "none",
  myLinkCount: 2,
}

/**
 * The category slugs the catalogue seeds.
 *
 * lib/marketplace reads categories from the database rather than from a constant,
 * so the source of truth for "every category" is the seed in the catalog
 * migration. It is read here rather than restated, so a category added to the
 * catalogue fails this test until it has a mark.
 */
function seededCategorySlugs(): string[] {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/20261114000100_catalog.sql"),
    "utf8",
  )
  const insert = /INSERT INTO public\.product_categories[\s\S]*?VALUES([\s\S]*?)ON CONFLICT/.exec(sql)

  if (insert === null) {
    throw new Error("the product_categories seed is not where this test expects it")
  }

  return [...insert[1].matchAll(/\(\s*\d+\s*,\s*'([^']+)'/g)].map((match) => match[1])
}

describe("the category placeholder map", () => {
  it("reads the nine categories the catalogue seeds", () => {
    // If this fails the seed moved, and the rest of this block is measuring
    // nothing. It is the one assertion about the source rather than the map.
    expect(seededCategorySlugs()).toEqual([
      "education",
      "software",
      "ebooks",
      "video",
      "audio",
      "graphics",
      "business",
      "health",
      "finance",
    ])
  })

  it("has a mark and a tint for every category the catalogue seeds", () => {
    const missing = seededCategorySlugs().filter((slug) => CATEGORY_VISUALS[slug] === undefined)

    expect(missing).toEqual([])
  })

  it("draws every seeded category on one of the five chromatic tints", () => {
    for (const slug of seededCategorySlugs()) {
      const visual = categoryVisual(slug, "")

      expect(CATEGORY_TINTS).toContain(visual.tint)
    }
  })

  it("uses all five tints across the catalogue, so no shelf is left colourless", () => {
    const used = new Set(seededCategorySlugs().map((slug) => categoryVisual(slug, "").tint))

    expect([...used].sort()).toEqual([...CATEGORY_TINTS].sort())
  })

  it("gives the same category the same tint every time it is asked", () => {
    // Stability is the whole point: a person learns that Books is blue, so the
    // answer may not depend on the grid, the order or the render.
    const first = categoryVisual("ebooks", "eBooks")
    const second = categoryVisual("ebooks", "eBooks")

    expect(first).toEqual(second)
    expect(first.tint).toBe(categoryVisual(" EBOOKS ", "anything").tint)
  })

  it("gives a category it has not been taught a tint of its own, derived from its name", () => {
    const derived = categoryVisual("pet-supplies", "Pet supplies")

    expect(CATEGORY_TINTS).toContain(derived.tint)
    // Same name, same tint: nothing random, nothing time-dependent.
    expect(derived.tint).toBe(categoryVisual("something-else", "Pet supplies").tint)
    expect(tintIndexFor("Pet supplies")).toBe(tintIndexFor("Pet supplies"))
  })

  it("falls back to the quiet neutral panel only when there is no name at all", () => {
    expect(categoryVisual("unheard-of", "").tint).toBe("neutral")
  })

  it("writes the tint classes out, so Tailwind can see every one of them", () => {
    for (const tint of [...CATEGORY_TINTS, "neutral"] as const) {
      const classes = categoryTintClasses(tint)

      expect(classes.panel).toBe(`bg-tint-${tint}-bg`)
      expect(classes.mark).toBe(`text-tint-${tint}-fg`)
    }
  })
})

describe("a product with no cover", () => {
  it("is drawn by its category instead of a grey block", () => {
    const markup = html(
      createElement(MarketplaceCard, { item: ITEM, coverUrl: null, categoryName: "eBooks" }),
    )
    const placeholder = markup.match(/<span aria-hidden="true" class="flex h-full w-full[^"]*"/)

    expect(placeholder).not.toBeNull()
    // The tint of eBooks, the mark inside it, and the category's name.
    expect(placeholder?.[0]).toContain("bg-tint-amber-bg")
    expect(markup).toContain("text-tint-amber-fg")
    expect(markup).toContain("<svg")
    expect(text(markup)).toContain("eBooks")
  })

  it("keeps the placeholder out of the accessibility tree", () => {
    const markup = html(
      createElement(MarketplaceCard, { item: ITEM, coverUrl: null, categoryName: "eBooks" }),
    )

    expect(markup).toContain('aria-hidden="true"')
    // The name appears once for a reader: the placeholder is decorative, and the
    // chip that repeats it over a photograph is not drawn when there is none.
    expect(markup.match(/eBooks/g)).toHaveLength(1)
  })

  it("gives two products in one category the same panel", () => {
    const first = html(
      createElement(CategoryPlaceholder, { categorySlug: "health", categoryName: "Health" }),
    )
    const second = html(
      createElement(CategoryPlaceholder, { categorySlug: "health", categoryName: "Health" }),
    )

    expect(first).toBe(second)
    expect(first).toContain("bg-tint-green-bg")
  })

  it("still puts the category chip on a photograph, where the name is not already written", () => {
    const markup = html(
      createElement(MarketplaceCard, {
        item: ITEM,
        coverUrl: "https://res.cloudinary.com/x/cover.jpg",
        categoryName: "eBooks",
      }),
    )

    expect(markup).toContain('src="https://res.cloudinary.com/x/cover.jpg"')
    expect(markup).toContain("absolute bottom-2 left-2")
    expect(text(markup)).toContain("eBooks")
  })
})

describe("the commission line", () => {
  it("sets the percentage large, tabular and in the brand, with the word beside it", () => {
    const markup = html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null }))
    const line = markup.match(/<p class="flex flex-wrap items-baseline[^"]*">[\s\S]*?<\/p>/)

    expect(line).not.toBeNull()
    expect(line?.[0]).toContain("text-display-sm")
    expect(line?.[0]).toContain("tabular")
    expect(line?.[0]).toContain("text-brand-700")
    expect(line?.[0]).toContain("25%")
    expect(line?.[0]).toContain("commission")
    // The word is small: it is the label, not a second headline.
    expect(line?.[0]).toContain("text-caption")
  })

  it("puts the earning in one line under the percentage", () => {
    const words = text(html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null })))

    expect(words).toContain("25% commission")
    expect(words).toContain("You earn ₦2,125 on each sale at full price")
  })

  it("is a plain row on a hairline rule, not a chip inside a tinted box", () => {
    const markup = html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null }))

    expect(markup).toContain("border-t border-border pt-3")
    // The commission no longer sits on the green tint panel, and there is no
    // percent chip inside it.
    expect(markup).not.toContain("bg-tint-green-bg px-3 py-2")
  })

  it("shows the percentage alone when the commission pays nothing", () => {
    const words = text(
      html(
        createElement(MarketplaceCard, { item: { ...ITEM, commissionBps: 0 }, coverUrl: null }),
      ),
    )

    expect(words).toContain("0% commission")
    expect(words).not.toContain("You earn")
  })
})

describe("the price row", () => {
  it("puts the price on the left and the access chip on the right of one line", () => {
    const markup = html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null }))
    const row = markup.match(/<div class="mt-3 flex items-center justify-between[^"]*">[\s\S]*?<\/div>/)

    expect(row).not.toBeNull()
    expect(row?.[0]).toContain("justify-between")
    // The price is first in the row and the chip is last: left and right.
    expect(row?.[0]?.indexOf("₦8,500")).toBeLessThan(row?.[0]?.indexOf("Open to all") ?? -1)
    expect(row?.[0]).toContain("shrink-0")
  })

  it("keeps the links count as text, not as another chip", () => {
    const markup = html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null }))
    const count = markup.match(/<p class="mt-1 text-caption text-text-subtle">([^<]*)<\/p>/)

    expect(count?.[1]).toBe("2 links")
  })
})

describe("the waiting grid", () => {
  it("pulses a tinted cover block rather than a grey box", () => {
    const markup = html(createElement(MarketplaceCardSkeleton))

    expect(markup).toContain("aspect-[16/10]")
    expect(markup).toContain("animate-pulse rounded-t-2xl bg-tint-neutral-bg")
    // No grey cover: the only grey blocks left are the lines of body text.
    expect(markup).not.toContain("aspect-[16/10] w-full rounded-t-2xl bg-surface-muted")
  })

  it("reserves the same blocks as the loaded card", () => {
    const markup = html(createElement(MarketplaceCardSkeleton))

    // The commission block, the price row and the one action, at the heights the
    // card draws them, so the grid does not jump when the products land.
    expect(markup).toContain("border-t border-border pt-3")
    expect(markup).toContain("h-11 w-full rounded-control")
    expect(markup).toContain('aria-hidden="true"')
  })
})

describe("an empty marketplace", () => {
  const base = { cloudName: "affilova" }

  it("says the filters matched nothing, and offers the way out", () => {
    const markup = html(
      createElement(MarketplaceResults, { ...base, items: [], narrowed: true, onClearFilters: vi.fn() }),
    )

    expect(text(markup)).toContain("No products match these filters")
    expect(text(markup)).toContain("Clear filters")
    expect(markup).toContain("bg-wash-gradient")
    expect(markup).toContain("/images/photography/shop-interior.jpg")
    expect(markup).toContain('alt=""')
  })

  it("says the marketplace is empty, without a button, when no filter is set", () => {
    const markup = html(createElement(MarketplaceResults, { ...base, items: [] }))
    const words = text(markup)

    expect(words).toContain("No products are live yet")
    expect(words).toContain("Products appear here once a vendor publishes one.")
    // Nothing to clear, and no photograph of a shop that is not there.
    expect(words).not.toContain("Clear filters")
    expect(words).not.toContain("No products match these filters")
    expect(markup).not.toContain("<img")
    expect(markup).toContain("bg-wash-gradient")
  })

  it("never shows the empty-marketplace panel while a filter is set", () => {
    const markup = html(
      createElement(MarketplaceResults, { ...base, items: [], narrowed: true }),
    )

    expect(text(markup)).not.toContain("No products are live yet")
  })
})
