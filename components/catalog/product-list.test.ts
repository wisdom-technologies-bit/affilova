import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// The products list, as a vendor reads it.
//
// The states a list can be in are the point of this file: a loaded grid, a grid
// that is still arriving, an empty list, a list that could not be read, a product
// with no cover, and a title long enough to push a card apart. Each is rendered
// and checked in words, because a card that looks right and says the wrong number
// is worse than one that looks plain.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/products",
  redirect: vi.fn(),
}))

vi.mock("@/lib/catalog/actions/vendor", () => ({
  listVendorProductsAction: vi.fn(async () => ({ ok: true, items: [], nextCursor: null })),
}))

import { ProductList } from "@/components/catalog/product-list"
import type { ProductSummary } from "@/lib/catalog/action-types"

const PRODUCT: ProductSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Instagram Growth Playbook",
  slug: "instagram-growth-playbook",
  shortDescription: "A playbook for growing an audience on Instagram.",
  priceKobo: 2_500_000,
  currency: "NGN",
  status: "draft",
  submittedAt: null,
  publishedAt: null,
  createdAt: "2026-11-17T09:00:00.000Z",
  updatedAt: "2026-11-17T09:00:00.000Z",
  rejectReason: null,
}

const LONG_TITLE =
  "The complete twelve-week programme for people who sell digital products to a very specific audience and want the whole calendar in one place"

function html(props: Partial<Parameters<typeof ProductList>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(ProductList, {
      status: "all",
      initialItems: [PRODUCT],
      initialCursor: null,
      ...props,
    }),
  )
}

function text(markup: string): string {
  return markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

describe("the products list", () => {
  it("shows the count in words above the grid", () => {
    expect(text(html())).toContain("1 product")
    expect(text(html({ initialItems: [PRODUCT, { ...PRODUCT, id: "22222222-2222-4222-8222-222222222222" }] }))).toContain(
      "2 products",
    )
    // A count that is still arriving must not claim a total it cannot know.
    expect(text(html({ initialCursor: "cursor-2" }))).toContain("1 product so far")
  })

  it("draws one card per product, with its status, price and actions", () => {
    const markup = html()

    expect(markup).toContain("Instagram Growth Playbook")
    expect(text(markup)).toContain("₦25,000")
    expect(text(markup)).toContain("Draft")
    expect(text(markup)).toContain("Updated 17 Nov 2026")
    expect(markup).toContain('aria-label="Edit Instagram Growth Playbook"')
    expect(markup).toContain('aria-label="View Instagram Growth Playbook"')
    // The card is the link target, and the link is the title.
    expect(markup).toContain(`href="/products/${PRODUCT.id}"`)
    // One card, not a table and a card.
    expect(markup.match(/Instagram Growth Playbook/g)?.length).toBe(4)
    expect(markup).not.toContain("<table")
  })

  it("draws the grid responsively: one column, two, then three", () => {
    const markup = html()

    expect(markup).toContain("grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3")
    // At 390 the card lies on its side; from 768 the cover is on top.
    expect(markup).toContain("flex min-w-0 gap-3 rounded-2xl")
    expect(markup).toContain("md:flex-col")
    expect(markup).toContain("md:aspect-[16/10]")
  })

  it("gives a product with no cover a designed block, never a broken image", () => {
    const markup = html()

    expect(markup).not.toContain("<img")
    expect(markup).toContain("bg-tint-neutral-bg")
    // The Phosphor package mark, hidden from assistive technology.
    expect(markup).toContain("<svg")
  })

  it("keeps a long title whole in its title attribute", () => {
    const markup = html({ initialItems: [{ ...PRODUCT, title: LONG_TITLE }] })

    expect(markup).toContain(`title="${LONG_TITLE}"`)
    expect(markup).toContain("truncate")
  })

  it("shows the rejection reason only when the product carries one", () => {
    const rejected = html({
      initialItems: [
        {
          ...PRODUCT,
          status: "rejected",
          rejectReason: "The cover image contains a price that does not match the listing.",
        },
      ],
    })
    const rejectedSilent = html({ initialItems: [{ ...PRODUCT, status: "rejected" }] })

    expect(text(rejected)).toContain("The cover image contains a price")
    expect(text(rejectedSilent)).toContain("Rejected")
    expect(text(rejectedSilent)).not.toContain("The cover image contains a price")
  })

  it("opens with a designed panel when there is nothing at all", () => {
    const markup = html({ initialItems: [] })
    const words = text(markup)

    expect(words).toContain("Add your first product")
    expect(words).toContain("Create a product and set its price.")
    expect(markup).toContain('href="/products/new"')
    // A different photograph from the overview's, and still a decorative one.
    expect(markup).toContain('src="/images/photography/dashboard-promo.jpg"')
    expect(markup).toContain('alt=""')
    expect(words).toContain("0 products")
  })

  it("keeps a one-line answer for a filtered tab", () => {
    const markup = html({ status: "rejected", initialItems: [] })

    expect(text(markup)).toContain("No rejected products.")
    // No invitation to create the first product from a filtered view.
    expect(markup).not.toContain('href="/products/new"')
    expect(markup).toContain('href="/products"')
  })

  it("draws skeleton cards the size of the cards while loading", () => {
    const markup = html({ initialItems: [], loading: true })

    expect(markup).toContain('aria-busy="true"')
    expect(text(markup)).toContain("Loading your products")
    expect(markup.match(/w-24 shrink-0 rounded-xl/g)?.length).toBe(6)
    expect(text(markup)).not.toContain("Add your first product")
  })

  it("announces an error instead of pretending the list is empty", () => {
    const markup = html({ initialItems: [], initialError: "Your products could not be loaded." })

    expect(markup).toContain('role="alert"')
    expect(text(markup)).toContain("Your products could not be loaded.")
    expect(text(markup)).not.toContain("Add your first product")
  })

  it("offers Load more only when there is another page", () => {
    expect(html({ initialCursor: "cursor-2" })).toContain("Load more")
    expect(html({ initialCursor: null })).not.toContain("Load more")
  })
})
