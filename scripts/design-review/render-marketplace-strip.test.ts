import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { GridItem } from "@/components/marketplace/product-grid"
import { MarketplaceStrip } from "@/components/public/home-marketplace"
import type { MarketplaceItem } from "@/lib/marketplace/types"

// The marketplace strip with products in it, as a fixture.
//
// The built app has no database, so the strip is absent on the running site and
// the screenshot of it empty is the real thing. This file produces the other
// state: the strip rendered with six example products, with the app's own
// compiled stylesheet inlined, so the screenshot shows the real component and the
// real CSS rather than a drawing of them.
//
// The products are fixtures. They are not in the app, they are not seeded, and
// they are not a claim about what is for sale: the marketplace is the only place
// that answers that question.
//
// Usage:
//
//   pnpm build
//   STRIP_FIXTURE=1 pnpm vitest run scripts/design-review/render-marketplace-strip.test.ts
//   google-chrome --headless --screenshot=... file://.../marketplace-strip--with-products.html

const OUT = join(process.cwd(), "docs/design-review/public-2")

function item(index: number, title: string, priceKobo: number, vendor: string): MarketplaceItem {
  return {
    productId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    slug: `example-product-${index}`,
    title,
    shortDescription: "An example product.",
    coverPublicId: null,
    priceKobo,
    compareAtPriceKobo: null,
    categorySlug: "templates",
    categoryName: "Templates",
    vendorName: vendor,
    vendorSlug: `example-vendor-${index}`,
  }
}

const FIXTURES: MarketplaceItem[] = [
  item(1, "Notion second brain, 2026 edition", 450_000, "Studio Pattern"),
  item(2, "Lightroom preset pack for skin tones", 1_200_000, "Ada Shoots"),
  item(3, "Invoice template for freelancers", 300_000, "Ledger Studio"),
  item(4, "Afrobeats drum kit, 120 loops", 800_000, "Kito Sound"),
  item(5, "Pitch deck for a seed round", 2_500_000, "Northline"),
  item(6, "Excel model for a small shop", 650_000, "Okafor Works"),
]

function stylesheet(): string {
  // Turbopack writes the compiled CSS next to the chunks, not in a css/ folder.
  const directory = join(process.cwd(), ".next/static/chunks")
  const files = readdirSync(directory).filter((name) => name.endsWith(".css"))

  return files.map((name) => readFileSync(join(directory, name), "utf8")).join("\n")
}

describe("the marketplace strip fixture", () => {
  it("renders six cards with the app's own stylesheet", () => {
    const items = FIXTURES.map((entry) => ({ item: entry, image: null })) as GridItem[]
    const html = renderToStaticMarkup(createElement(MarketplaceStrip, { items }))

    expect((html.match(/example-product-\d/g) ?? []).length).toBeGreaterThanOrEqual(6)

    if (process.env.STRIP_FIXTURE !== "1") {
      return
    }

    mkdirSync(OUT, { recursive: true })
    writeFileSync(
      join(OUT, "marketplace-strip--with-products.html"),
      `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>The marketplace strip, with products (fixture)</title>
<style>${stylesheet()}</style>
</head>
<body class="bg-background">${html}</body>
</html>`,
    )
  })
})
