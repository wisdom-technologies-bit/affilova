import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// The merchant overview, as a vendor reads it.
//
// What is checked here is the shape of the page rather than its plumbing: one
// dark card and only one, the money the page is about inside it, a balance with
// both amounts written as text, a chart row and a list of products whose share of
// the revenue is beside every bar rather than only in the bar.
//
// The grid rules are checked twice: once as arithmetic (a count of cards never
// leaves a hole at either width) and once in the markup (the last card carries
// the span that fills the row).

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  redirect: vi.fn(),
}))

import { KPI_COLUMNS_XL, spannedCells, spansFor } from "@/components/affiliate/kpi-grid"
import { MerchantOverviewPanel } from "@/components/merchant/overview-panel"
import { resolveRange } from "@/lib/dates/lagos"
import type { VendorDailyPoint, VendorOverview, VendorTopProduct } from "@/lib/merchant/types"

const NOW = new Date("2026-11-22T10:00:00.000Z")

function lastSevenDays() {
  const resolved = resolveRange({ preset: "last7" }, NOW)

  if (!resolved.ok) {
    throw new Error("the review range must resolve")
  }

  return resolved.range
}

const range = lastSevenDays()

const OVERVIEW: VendorOverview = {
  orders: 3,
  grossKobo: 1300000,
  vendorNetKobo: 1130250,
  platformFeeKobo: 130000,
  affiliateCommissionKobo: 30000,
  affiliateOrders: 1,
  refundsCount: 1,
  refundsKobo: 500000,
  refundRateBps: 3846,
  pendingKobo: 1576500,
  availableKobo: 2425000,
}

const SERIES: VendorDailyPoint[] = [
  { day: "2026-11-17", orders: 1, grossKobo: 500000, vendorNetKobo: 446250 },
  { day: "2026-11-18", orders: 0, grossKobo: 0, vendorNetKobo: 0 },
  { day: "2026-11-19", orders: 2, grossKobo: 800000, vendorNetKobo: 684000 },
]

const PRODUCTS: VendorTopProduct[] = [
  {
    productId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    title: "Account Product A",
    orders: 2,
    grossKobo: 1000000,
    refunds: 0,
  },
  {
    productId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    title: "Account Product B",
    orders: 1,
    grossKobo: 300000,
    refunds: 1,
  },
]

function html(props: Partial<Parameters<typeof MerchantOverviewPanel>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(MerchantOverviewPanel, {
      range,
      today: "2026-11-22",
      overview: OVERVIEW,
      series: SERIES,
      topProducts: PRODUCTS,
      ...props,
    }),
  )
}

function text(markup: string): string {
  return markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

describe("the merchant overview", () => {
  it("puts the vendor's own earnings in the one dark card, and nothing else there", () => {
    const markup = html()

    expect(markup.match(/bg-feature-gradient\b/g) ?? []).toHaveLength(1)
    expect(text(markup)).toContain("Your earnings")
    // What is left after the fee, the commission and the VAT: 1,130,250 kobo.
    expect(text(markup)).toContain("₦11,302.50")
    expect(text(markup)).toContain("16 Nov 2026 to 22 Nov 2026")
  })

  it("shows the range's numbers with their definitions", () => {
    const markup = text(html())

    for (const label of [
      "Gross sales",
      "Orders",
      "Refunds",
      "Affiliate share",
      "Platform fee",
      "Available balance",
      "Pending balance",
    ]) {
      expect(markup).toContain(label)
    }

    expect(markup).toContain("₦13,000")
    expect(markup).toContain("38.46%")
    expect(markup).toContain("How these are calculated")
    expect(markup).toContain("Withdrawals are on your payout details page.")
  })

  it("writes both balance amounts as text beside the ring", () => {
    const markup = html()
    const words = text(markup)

    expect(words).toContain("₦24,250")
    expect(words).toContain("₦15,765")
    expect(words).toContain("61%")
    expect(words).toContain("39%")
    expect(markup).toContain('aria-label="Balance: ₦24,250 available and ₦15,765 pending')
  })

  it("draws the money chart across two thirds and the orders chart across one", () => {
    const markup = html()

    expect(markup).toContain("lg:col-span-2")
    expect(text(markup)).toContain("Gross sales per day")
    expect(text(markup)).toContain("Orders per day")
    // The busiest day is named in words, not only coloured in.
    expect(text(markup)).toContain("Peak ₦8,000 on 19 Nov 2026")
    expect(text(markup)).toContain("Most orders: 2 on 19 Nov 2026")
    // Both charts are the interactive layer, so both carry a live region.
    expect(markup.match(/aria-live="polite"/g) ?? []).toHaveLength(2)
  })

  it("lists the top products with the share of revenue beside every bar", () => {
    const words = text(html())

    expect(words).toContain("Account Product A")
    expect(words).toContain("Account Product B")
    expect(words).toContain("2 orders")
    expect(words).toContain("1 order")
    expect(words).toContain("₦10,000")
    expect(words).toContain("₦3,000")
    // 1,000,000 of 1,300,000 is 77%, and the figure is text, not only a width.
    expect(words).toContain("77%")
    expect(words).toContain("23%")
  })

  it("fills every cell of the grid at both widths", () => {
    for (const cards of [6, 7]) {
      const spans = spansFor(cards, KPI_COLUMNS_XL.xl)

      expect(spannedCells(spans, KPI_COLUMNS_XL.xl) % KPI_COLUMNS_XL.xl, `${cards} cards`).toBe(0)
      expect(spannedCells(spans, KPI_COLUMNS_XL.base) % KPI_COLUMNS_XL.base, `${cards} cards`).toBe(0)
    }

    // Seven small cards and the feature card are nine cells at four columns: the
    // last one takes the whole final row rather than leaving a hole.
    expect(spansFor(7, KPI_COLUMNS_XL.xl)[6].lg).toBe(4)
  })

  it("survives values long enough to break a card", () => {
    const markup = html({
      overview: {
        ...OVERVIEW,
        grossKobo: 9_876_543_210_00,
        vendorNetKobo: 8_765_432_100_00,
        platformFeeKobo: 987_654_321_00,
        refundsKobo: 123_456_789_00,
        pendingKobo: 1_234_567_890_00,
        availableKobo: 9_876_543_210_00,
        orders: 765_432,
        affiliateOrders: 654_321,
        refundsCount: 12_345,
      },
    })
    const words = text(markup)

    expect(words).toContain("₦9,876,543,210")
    expect(words).toContain("₦8,765,432,100")
    expect(words).toContain("765,432")
    expect(markup).toContain("tabular")
    // A card wraps rather than truncating a figure into an ellipsis.
    expect(words).not.toContain("…")
  })

  it("shows skeletons the size of the layout while loading", () => {
    const markup = html({ overview: null, series: [], topProducts: [], loading: true })

    expect(markup).toContain('aria-busy="true"')
    expect(text(markup)).toContain("Loading your numbers")
    // The skeleton is the same four-column grid, so nothing moves when it lands.
    expect(markup).toContain("xl:grid-cols-4")
    expect(text(markup)).not.toContain("Gross sales")
  })

  it("says one sentence when the read failed", () => {
    const markup = html({ error: "The numbers could not be loaded just now." })

    expect(markup).toContain('role="alert"')
    expect(text(markup)).toContain("The numbers could not be loaded just now.")
  })

  it("offers the first real steps when the range has no sales", () => {
    const markup = html({
      overview: { ...OVERVIEW, orders: 0, grossKobo: 0, vendorNetKobo: 0 },
      series: [],
      topProducts: [],
    })
    const words = text(markup)

    expect(words).toContain("Add your first product")
    expect(words).toContain("No sales in this range yet.")
    expect(words).toContain("Create a product and set its price.")
    expect(words).toContain("Add a cover image and the file buyers receive.")
    expect(markup).toContain('href="/products/new"')
    // The panel's photograph is decorative and loads from the approved set.
    expect(markup).toContain('src="/images/photography/auth-main.jpg"')
    expect(markup).toContain('alt=""')
  })
})
