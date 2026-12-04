import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { GridItem } from "../components/marketplace/product-grid"
import { MarketplaceStrip, loadMarketplaceStrip } from "../components/public/home-marketplace"
import type { MarketplaceItem, MarketplacePage } from "../lib/marketplace/types"

// The live marketplace strip on the home page.
//
// The strip is the one part of the page that can be empty, and the three states
// that matter are the three a static render cannot show: a page with products, a
// page with none, and a read that fails. The page must never fail because of it,
// so the loader catches and returns null, and the section renders only when there
// is something honest to put in it.
//
// Six is the ceiling. The listing answers twelve, and a home page that repeats the
// whole marketplace is the marketplace.

function product(index: number): MarketplaceItem {
  return {
    productId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    slug: `product-${index}`,
    title: `Product ${index}`,
    shortDescription: "A product.",
    coverPublicId: null,
    priceKobo: 500_000 + index,
    compareAtPriceKobo: null,
    categorySlug: "design",
    categoryName: "Design",
    vendorName: `Vendor ${index}`,
    vendorSlug: `vendor-${index}`,
  }
}

function page(count: number): MarketplacePage {
  return {
    items: Array.from({ length: count }, (_, index) => product(index + 1)),
    nextCursor: null,
    total: count,
  }
}

describe("the marketplace strip's loader", () => {
  it("returns the products it is given", async () => {
    const items = await loadMarketplaceStrip({
      read: async () => page(4),
      cloudName: () => "example",
    })

    expect(items).toHaveLength(4)
  })

  it("never returns more than six", async () => {
    const items = await loadMarketplaceStrip({
      read: async () => page(12),
      cloudName: () => "example",
    })

    expect(items).toHaveLength(6)
  })

  it("returns nothing when the read returns an empty page", async () => {
    const items = await loadMarketplaceStrip({
      read: async () => page(0),
      cloudName: () => "example",
    })

    expect(items).toBeNull()
  })

  it("returns nothing when the read throws, and does not throw itself", async () => {
    const items = await loadMarketplaceStrip({
      read: async () => {
        throw new Error("connection refused at postgres://user:secret@host/db")
      },
      cloudName: () => "example",
    })

    expect(items).toBeNull()
  })

  it("logs a warning with a reason and nothing else", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

    await loadMarketplaceStrip({
      read: async () => {
        throw new Error("connection refused at postgres://user:secret@host/db")
      },
      cloudName: () => "example",
    })

    const logged = warn.mock.calls.map((call) => call.join(" ")).join("\n")

    expect(logged).toContain("home_marketplace_read_failed")
    // Nothing that would be a credential or an address if it reached a log sink.
    expect(logged).not.toContain("postgres://")
    expect(logged).not.toContain("secret")

    warn.mockRestore()
  })
})

describe("the strip", () => {
  const items = Array.from({ length: 8 }, (_, index) => ({
    item: product(index + 1),
    image: null,
  })) as GridItem[]

  const html = renderToStaticMarkup(createElement(MarketplaceStrip, { items }))

  it("shows at most six cards even when handed more", () => {
    expect((html.match(/Product \d+/g) ?? []).length).toBe(6)
  })

  it("links to the marketplace", () => {
    expect(html).toContain('href="/marketplace"')
    expect(html).toContain("Browse the marketplace")
  })

  it("links each card to a route that exists", () => {
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1] ?? "")
    const allowed = [/^\/marketplace$/, /^\/p\/[a-z0-9-]+$/, /^\/store\/[a-z0-9-]+$/, /^\/sign-up$/]

    for (const href of hrefs) {
      expect(allowed.some((pattern) => pattern.test(href)), href).toBe(true)
    }
  })

  it("has one heading and a labelled scroll row", () => {
    expect((html.match(/<h2/g) ?? []).length).toBe(1)
    expect(html).toContain('aria-label="Products in the marketplace"')
  })
})

describe("the section on the page", () => {
  it("renders nothing at all when there is nothing to show", async () => {
    const { HomeMarketplace } = await import("../components/public/home-marketplace")
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

    // The default loader reads the public listing, which is unavailable in this
    // environment, so this is the same path a failed read takes on the server.
    const rendered = await HomeMarketplace()

    expect(rendered).toBeNull()
    warn.mockRestore()
  })
})
