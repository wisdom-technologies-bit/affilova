import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// The visual pass on the two screens an affiliate uses most: the marketplace and
// My links.
//
// These are render tests. Each one puts a real component on a page with the props
// a read would hand it, and then reads what a person would read: the word on a
// chip, the sentence beside a price, the action that is offered, and the action
// that is not. The arithmetic behind the earnings sentence has its own table in
// lib/affiliate/earnings.test.ts; what is checked here is that the card says it.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/marketplace",
  redirect: vi.fn(),
}))

import {
  MarketplaceBrowser,
  MarketplaceResults,
  filtersActive,
  resultWords,
} from "./marketplace-browser"
import { MarketplaceCard, accessChipFor, vendorInitials } from "./marketplace-card"
import { CopyButton, COPY_CONFIRM_MS } from "./copy-button"
import { LinksView } from "./links-view"
import { ShareLinks } from "./share-links"
import type {
  AffiliateApproval,
  LinkStat,
  MarketplaceAccess,
  MarketplaceItem,
} from "@/lib/affiliate/read-types"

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

function html(node: React.ReactElement): string {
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
  coverPublicId: "products/calm",
  vendorName: "Ada Press",
  categorySlug: "books",
  priceKobo: 850_000,
  commissionBps: 2_000,
  affiliateApproval: "open",
  myAccess: "approved",
  myLinkCount: 2,
}

const LINK: LinkStat = {
  linkId: "55555555-5555-4555-8555-555555555501",
  code: "clm7x2",
  alias: "focus-newsletter",
  label: "Instagram story",
  productTitle: "The Calm Notebook",
  coverUrl: null,
  status: "active",
  clicks: 812,
  uniqueClicks: 590,
  orders: 24,
  commissionKobo: 1_260_000,
}

/** Every button that carries aria-pressed, as its own tag and children. */
function pressedButtons(markup: string): string[] {
  return [...markup.matchAll(/<button\b[^>]*aria-pressed="(?:true|false)"[^>]*>[\s\S]*?<\/button>/g)].map(
    (match) => match[0],
  )
}

describe("the access chip on a marketplace card", () => {
  const STATES: readonly {
    approval: AffiliateApproval
    access: MarketplaceAccess
    chip: string
    action: "Get link" | "Request access" | null
  }[] = [
    { approval: "open", access: "none", chip: "Open to all", action: "Get link" },
    { approval: "approval", access: "none", chip: "Needs approval", action: "Request access" },
    { approval: "invite", access: "none", chip: "Invite only", action: null },
    { approval: "approval", access: "approved", chip: "Approved", action: "Get link" },
    { approval: "open", access: "approved", chip: "Approved", action: "Get link" },
    { approval: "approval", access: "pending", chip: "Request pending", action: null },
    { approval: "approval", access: "rejected", chip: "Declined", action: null },
    { approval: "approval", access: "blocked", chip: "Blocked", action: null },
  ]

  for (const state of STATES) {
    it(`${state.approval} + ${state.access}: "${state.chip}", ${state.action ?? "no action"}`, () => {
      const markup = html(
        createElement(MarketplaceCard, {
          item: { ...ITEM, affiliateApproval: state.approval, myAccess: state.access },
          coverUrl: null,
        }),
      )
      const words = text(markup)

      // The word is on the card, and the chip carries a mark beside it, so the
      // state never depends on the colour of the tint.
      expect(words).toContain(state.chip)
      expect(accessChipFor({ affiliateApproval: state.approval, myAccess: state.access }).label).toBe(
        state.chip,
      )

      if (state.action === "Get link") {
        expect(words).toContain("Get link")
        expect(words).not.toContain("Request access")
      }

      if (state.action === "Request access") {
        expect(words).toContain("Request access")
        expect(words).not.toContain("Get link")
      }

      if (state.action === null) {
        expect(words).not.toContain("Get link")
        expect(words).not.toContain("Request access")
      }
    })
  }

  it("draws the chip with an icon as well as a word", () => {
    const markup = html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null }))

    // The chip is the only element with its tint classes, and it holds an svg.
    const chip = markup.match(/<span class="inline-flex items-center gap-1\.5[^"]*"[^>]*>[\s\S]*?<\/span>/)

    expect(chip).not.toBeNull()
    expect(chip?.[0]).toContain("<svg")
    expect(chip?.[0]).toContain("Approved")
  })

  it("shows the stored reason and no button when the vendor declined or blocked", () => {
    for (const access of ["rejected", "blocked"] as const) {
      const words = text(
        html(
          createElement(MarketplaceCard, {
            item: { ...ITEM, affiliateApproval: "approval", myAccess: access },
            coverUrl: null,
          }),
        ),
      )

      expect(words).toContain(access === "blocked" ? "has blocked you" : "declined your request")
      expect(words).not.toContain("Get link")
      expect(words).not.toContain("Request access")
    }
  })

  it("keeps the vendor's own words about how the product is opened", () => {
    const words = text(
      html(
        createElement(MarketplaceCard, {
          item: { ...ITEM, affiliateApproval: "approval", myAccess: "approved" },
          coverUrl: null,
        }),
      ),
    )

    expect(words).toContain("Approval required")
  })
})

describe("a marketplace card", () => {
  it("shows a cover when the read resolved one, and never a broken image", () => {
    const withCover = html(
      createElement(MarketplaceCard, { item: ITEM, coverUrl: "https://res.cloudinary.com/x/cover.jpg" }),
    )

    expect(withCover).toContain('src="https://res.cloudinary.com/x/cover.jpg"')
    expect(withCover).toContain('alt=""')
    expect(withCover).toContain('loading="lazy"')

    const withoutCover = html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null }))

    expect(withoutCover).not.toContain("<img")
    // The designed block, not an empty box: the package mark is drawn inside it.
    expect(withoutCover).toContain("aspect-[16/10]")
    expect(withoutCover).toContain("<svg")
  })

  it("puts the category on the cover when the page knows its name", () => {
    const markup = html(
      createElement(MarketplaceCard, { item: ITEM, coverUrl: null, categoryName: "Books" }),
    )

    expect(text(markup)).toContain("Books")
  })

  it("holds a very long title and vendor name without losing either", () => {
    const title = "A notebook for people who write a great deal every single day of the week"
    const vendorName = "The Northern Nigeria Stationery and Paper Collective"

    const markup = html(
      createElement(MarketplaceCard, {
        item: { ...ITEM, title, vendorName },
        coverUrl: null,
      }),
    )

    // The whole title is in the attribute even though the card shows two lines.
    expect(markup).toContain(`title="${title}"`)
    expect(text(markup)).toContain(title)
    // The vendor is drawn with its initials and cut with an ellipsis, not wrapped
    // onto a fourth line.
    expect(vendorInitials(vendorName)).toBe("TN")
    expect(text(markup)).toContain("TN")
    expect(markup).toContain("truncate")
  })

  it("says what one sale pays, in words, from the stored price and commission", () => {
    const words = text(html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null })))

    expect(words).toContain("20% commission")
    expect(words).toContain("You earn ₦1,700 on each sale at full price")
    expect(words).toContain("₦8,500")
  })

  it("shows no earnings sentence when the commission is nothing", () => {
    const words = text(
      html(
        createElement(MarketplaceCard, {
          item: { ...ITEM, commissionBps: 0 },
          coverUrl: null,
        }),
      ),
    )

    expect(words).toContain("0% commission")
    expect(words).not.toContain("You earn")
  })

  it("never shows a compare-at price, because the read holds none", () => {
    const markup = html(createElement(MarketplaceCard, { item: ITEM, coverUrl: null }))

    expect(markup).not.toContain("line-through")
  })
})

describe("the marketplace toolbar", () => {
  const browser = (filters: { q?: string; category?: string; minCommissionBps?: number }) =>
    html(
      createElement(MarketplaceBrowser, {
        initialPage: { items: [ITEM], nextCursor: "cursor-2" },
        initialError: null,
        initialFilters: {
          q: filters.q ?? "",
          category: filters.category ?? "",
          minCommissionBps: filters.minCommissionBps ?? 0,
          sort: "newest",
        },
        categories: [
          { slug: "books", name: "Books" },
          { slug: "audio", name: "Audio" },
        ],
        cloudName: "affilova",
      }),
    )

  it("is one sticky bar under the topbar, with the search, the chips and the sort", () => {
    const markup = browser({})
    const form = markup.match(/<form[^>]*aria-label="Filter the marketplace"[^>]*>/)

    expect(form).not.toBeNull()
    expect(form?.[0]).toContain("sticky")
    expect(form?.[0]).toContain("top-topbar")

    expect(text(markup)).toContain("All categories")
    expect(text(markup)).toContain("Books")
    expect(text(markup)).toContain("Audio")
    expect(text(markup)).toContain("Sort")
    expect(text(markup)).toContain("Newest")
  })

  it("marks the chosen category with a tick as well as a fill", () => {
    const markup = browser({ category: "books" })
    const chips = pressedButtons(markup)

    const selected = chips.filter((chip) => chip.includes('aria-pressed="true"'))
    const unselected = chips.filter((chip) => chip.includes('aria-pressed="false"'))

    expect(selected).toHaveLength(1)
    expect(unselected.length).toBeGreaterThan(0)

    // Not colour alone: the selected chip draws a check and is pressed.
    expect(selected[0]).toContain("<svg")
    expect(selected[0]).toContain("Books")
    expect(selected[0]).toContain("bg-brand-700")

    for (const chip of unselected) {
      expect(chip).not.toContain("bg-brand-700")
    }
  })

  it("offers the clear button only while a filter narrows the list", () => {
    expect(text(browser({}))).not.toContain("Clear filters")
    expect(text(browser({ q: "notebook" }))).toContain("Clear filters")
    expect(text(browser({ category: "books" }))).toContain("Clear filters")
    expect(text(browser({ minCommissionBps: 2_000 }))).toContain("Clear filters")
  })

  it("counts the results in words", () => {
    expect(resultWords(1, false)).toBe("1 product shown.")
    expect(resultWords(48, true)).toBe("48 products shown, more available.")
    expect(text(browser({}))).toContain("1 product shown, more available.")
  })

  it("treats a sort as an order, not as a filter", () => {
    expect(filtersActive({ q: "", category: "", minCommissionBps: 0, sort: "commission" })).toBe(false)
    expect(filtersActive({ q: "a", category: "", minCommissionBps: 0, sort: "newest" })).toBe(true)
  })
})

describe("the marketplace states", () => {
  const base = { cloudName: "affilova" }

  it("says what to try, and offers the way out, when nothing matches", () => {
    const markup = html(
      createElement(MarketplaceResults, { ...base, items: [], narrowed: true, onClearFilters: vi.fn() }),
    )
    const words = text(markup)

    expect(words).toContain("No products match these filters")
    expect(words).toContain("Clear filters")
    // The panel is the quiet wash, and it carries one of the approved photographs.
    expect(markup).toContain("bg-wash-gradient")
    expect(markup).toContain("/images/photography/shop-interior.jpg")
    expect(markup).toContain('alt=""')
  })

  it("draws skeleton cards in the grid the products will take", () => {
    const markup = html(createElement(MarketplaceResults, { ...base, items: [], loading: true }))

    expect(markup).toContain('aria-busy="true"')
    expect(markup).toContain('role="status"')
    expect(text(markup)).toContain("Loading the marketplace")
    // The same three columns the real grid uses, so nothing reflows on arrival.
    expect(markup).toContain("md:grid-cols-2 xl:grid-cols-3")
  })

  it("announces a failed read and shows no grid", () => {
    const markup = html(
      createElement(MarketplaceResults, {
        ...base,
        items: [],
        error: "The marketplace could not be loaded just now.",
      }),
    )

    expect(markup).toContain('role="alert"')
    expect(text(markup)).toContain("The marketplace could not be loaded just now.")
    expect(markup).not.toContain("<li")
  })
})

describe("the copy confirmation", () => {
  it("is announced in a live region and is drawn only beside an icon button", () => {
    const markup = html(
      createElement(CopyButton, {
        value: "https://affilova.example.com/r/abc",
        iconOnly: true,
        ariaLabel: "Copy link for The Calm Notebook",
      }),
    )

    expect(markup).toContain('aria-label="Copy link for The Calm Notebook"')
    expect(markup).toContain('aria-live="polite"')
    // Nothing has been copied yet, so the region is present but silent and takes
    // no room on the row.
    expect(markup).toContain("sr-only")
    expect(text(markup).trim()).toBe("")
  })

  it("clears the confirmation after two seconds", () => {
    expect(COPY_CONFIRM_MS).toBe(2000)
  })
})

describe("my links", () => {
  it("puts the short link in a monospace pill with a named copy button", () => {
    const markup = html(
      createElement(LinksView, {
        initialError: null,
        from: "2026-11-14",
        to: "2026-11-20",
        initialPage: { items: [LINK], nextCursor: null },
      }),
    )

    expect(markup).toContain("font-mono")
    expect(markup).toContain("https://affilova.vercel.app/r/focus-newsletter")
    expect(markup).toContain('aria-label="Copy link for The Calm Notebook"')
  })

  it("shows the four numbers the read returns, each with its own label", () => {
    const words = text(
      html(
        createElement(LinksView, {
          initialError: null,
          from: "2026-11-14",
          to: "2026-11-20",
          initialPage: { items: [LINK], nextCursor: null },
        }),
      ),
    )

    for (const label of ["Clicks", "Unique clicks", "Orders", "Commission"]) {
      expect(words).toContain(label)
    }

    expect(words).toContain("812")
    expect(words).toContain("590")
    expect(words).toContain("24")
    expect(words).toContain("₦12,600")
  })

  it("draws the designed block when the product has no cover", () => {
    const markup = html(
      createElement(LinksView, {
        initialError: null,
        from: "2026-11-14",
        to: "2026-11-20",
        initialPage: { items: [LINK], nextCursor: null },
      }),
    )

    expect(markup).not.toContain("<img")
    expect(markup).toContain("h-14 w-14")
  })

  it("draws the product's cover as a 56px rounded thumbnail", () => {
    const coverUrl =
      "https://res.cloudinary.com/demo-cloud/image/upload/c_fill,w_400,h_300,f_auto,q_auto/affilova/products/cover-a"

    const markup = html(
      createElement(LinksView, {
        initialError: null,
        from: "2026-11-14",
        to: "2026-11-20",
        initialPage: { items: [{ ...LINK, coverUrl }], nextCursor: null },
      }),
    )

    const images = [...markup.matchAll(/<img\b[^>]*>/g)].map((match) => match[0])

    expect(images).toHaveLength(1)
    expect(images[0]).toContain(`src="${coverUrl}"`)
    // Decorative: the row's heading already names the product.
    expect(images[0]).toContain('alt=""')
    expect(images[0]).toContain('width="56"')
    expect(images[0]).toContain('height="56"')
    expect(images[0]).toContain("h-14 w-14")
    expect(images[0]).toContain("rounded-xl")
    expect(images[0]).toContain("object-cover")
    expect(images[0]).toContain('loading="lazy"')
  })

  it("keeps the row in place when a cover arrives, because the block is the same 56px", () => {
    const withCover = html(
      createElement(LinksView, {
        initialError: null,
        from: "2026-11-14",
        to: "2026-11-20",
        initialPage: { items: [{ ...LINK, coverUrl: "https://res.cloudinary.com/c/x.jpg" }], nextCursor: null },
      }),
    )
    const withoutCover = html(
      createElement(LinksView, {
        initialError: null,
        from: "2026-11-14",
        to: "2026-11-20",
        initialPage: { items: [LINK], nextCursor: null },
      }),
    )

    expect(withCover).toContain("h-14 w-14")
    expect(withoutCover).toContain("h-14 w-14")
    expect(withCover).toContain("rounded-xl")
    expect(withoutCover).toContain("rounded-xl")
  })

  it("shows no totals strip, because the list is a page of links", () => {
    const words = text(
      html(
        createElement(LinksView, {
          initialError: null,
          from: "2026-11-14",
          to: "2026-11-20",
          initialPage: { items: [LINK], nextCursor: "cursor-2" },
        }),
      ),
    )

    expect(words).not.toContain("Total")
    expect(words).toContain("Load more links")
  })

  it("shows skeleton rows at the size of the rows that are coming", () => {
    const markup = html(
      createElement(LinksView, {
        initialError: null,
        from: "2026-11-14",
        to: "2026-11-20",
        initialPage: { items: [], nextCursor: null },
        loading: true,
      }),
    )

    expect(markup).toContain('aria-busy="true"')
    expect(text(markup)).toContain("Loading your links")
    expect(markup).toContain("h-14 w-14")
  })
})

describe("the share row", () => {
  it("names every service, and shows the word from 1024 up", () => {
    const markup = html(createElement(ShareLinks, { url: "https://a.example/r/x", title: "A product" }))

    for (const label of ["WhatsApp", "X", "Facebook", "Telegram"]) {
      expect(markup).toContain(`aria-label="Share on ${label}"`)
    }

    expect(text(markup)).toContain("WhatsApp")
    expect(markup).toContain("hidden lg:inline")
    expect(markup).toContain('rel="noopener noreferrer"')
  })
})
