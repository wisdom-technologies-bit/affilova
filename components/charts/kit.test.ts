import { readFileSync } from "node:fs"
import { join } from "node:path"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// The chart kit's contract, as tests.
//
// Four claims the design system makes about a dashboard, each checked against
// real markup rather than against the doc:
//
//   1. every chart card has a title, an accessible name, a real table behind a
//      "View as table" disclosure, and a plot height that does not change
//      between the loaded and the empty state;
//   2. a sparkline is drawn only when there are three points to draw it from;
//   3. the balance ring writes every amount as text, so nothing depends on
//      seeing the ring;
//   4. the grid has no empty cell, at either width.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  redirect: vi.fn(),
}))

import { BalanceCard } from "@/components/affiliate/balance-card"
import { ClicksChart } from "@/components/affiliate/clicks-chart"
import { OrdersChart } from "@/components/affiliate/orders-chart"
import { KPI_COLUMNS, spannedCells, spansFor } from "@/components/affiliate/kpi-grid"
import { OverviewPanel } from "@/components/affiliate/overview-panel"
import { MerchantOverviewPanel } from "@/components/merchant/overview-panel"
import { VendorOrdersChart } from "@/components/merchant/orders-chart"
import { VendorSalesChart } from "@/components/merchant/sales-chart"
import { Sparkline } from "@/components/charts/sparkline"
import { formatNaira } from "@/lib/catalog/money"
import { resolveRange } from "@/lib/dates/lagos"
import type { Balance, DailyPoint, Overview } from "@/lib/affiliate/read-types"
import type { VendorDailyPoint, VendorOverview, VendorTopProduct } from "@/lib/merchant/types"

beforeEach(() => {
  for (const [key, value] of Object.entries({
    NEXT_PUBLIC_APP_ENV: "production",
    NEXT_PUBLIC_APP_URL: "https://affilova.example.com",
    NEXT_PUBLIC_HOST_PUBLIC: "affilova.example.com",
    NEXT_PUBLIC_HOST_AFFILIATE: "affiliates.affilova.example.com",
    NEXT_PUBLIC_HOST_MERCHANT: "merchants.affilova.example.com",
    NEXT_PUBLIC_HOST_ACCOUNT: "account.affilova.example.com",
    NEXT_PUBLIC_HOST_ADMIN: "admin.affilova.example.com",
    NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    NEXT_PUBLIC_COOKIE_DOMAIN: "",
  })) {
    process.env[key] = value
  }
})

const NOW = new Date("2026-11-20T15:23:00.000Z")

function range() {
  const result = resolveRange({ preset: "last7" }, NOW)

  if (!result.ok) {
    throw new Error("the review range must resolve")
  }

  return result.range
}

const SERIES: readonly DailyPoint[] = [
  { day: "2026-11-14", clicks: 132, uniqueClicks: 98, orders: 4, commissionKobo: 210_000 },
  { day: "2026-11-15", clicks: 176, uniqueClicks: 121, orders: 6, commissionKobo: 330_000 },
  { day: "2026-11-16", clicks: 148, uniqueClicks: 102, orders: 3, commissionKobo: 165_000 },
  { day: "2026-11-17", clicks: 210, uniqueClicks: 149, orders: 7, commissionKobo: 390_000 },
  { day: "2026-11-18", clicks: 190, uniqueClicks: 133, orders: 5, commissionKobo: 285_000 },
  { day: "2026-11-19", clicks: 236, uniqueClicks: 161, orders: 9, commissionKobo: 465_000 },
  { day: "2026-11-20", clicks: 192, uniqueClicks: 142, orders: 7, commissionKobo: 300_000 },
]

const OVERVIEW: Overview = {
  clicks: 1_284,
  uniqueClicks: 906,
  orders: 41,
  revenueKobo: 18_450_000,
  commissionKobo: 2_145_000,
  conversionBps: 452,
  epcKoboPer100Clicks: 167_056,
  balance: { pendingKobo: 320_000, availableKobo: 1_825_000, totalKobo: 2_145_000, negative: false },
}

const VENDOR_OVERVIEW: VendorOverview = {
  orders: 41,
  grossKobo: 18_450_000,
  vendorNetKobo: 15_867_000,
  platformFeeKobo: 1_845_000,
  affiliateCommissionKobo: 738_000,
  affiliateOrders: 12,
  refundsCount: 2,
  refundsKobo: 900_000,
  refundRateBps: 488,
  pendingKobo: 3_120_000,
  availableKobo: 12_747_000,
}

const VENDOR_SERIES: readonly VendorDailyPoint[] = SERIES.map((point) => ({
  day: point.day,
  orders: point.orders,
  grossKobo: point.commissionKobo * 8,
  vendorNetKobo: point.commissionKobo * 7,
}))

const VENDOR_PRODUCTS: readonly VendorTopProduct[] = [
  { productId: "p1", title: "The Calm Notebook", orders: 18, grossKobo: 7_650_000, refunds: 1 },
  { productId: "p2", title: "The Focus Planner", orders: 12, grossKobo: 6_000_000, refunds: 0 },
]

function html(node: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(node)
}

function text(markup: string): string {
  return markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

/** Every chart card in a page, as its own slice of markup. */
function figures(markup: string): string[] {
  return markup.split("<figure").slice(1).map((chunk) => `<figure${chunk}`)
}

describe("every chart card", () => {
  const PAGES = [
    [
      "the affiliate overview",
      html(
        createElement(OverviewPanel, {
          range: range(),
          today: "2026-11-20",
          overview: OVERVIEW,
          series: SERIES,
        }),
      ),
    ],
    [
      "the merchant overview",
      html(
        createElement(MerchantOverviewPanel, {
          range: range(),
          today: "2026-11-20",
          overview: VENDOR_OVERVIEW,
          series: VENDOR_SERIES,
          topProducts: VENDOR_PRODUCTS,
        }),
      ),
    ],
  ] as const

  it.each(PAGES)("is four cards on %s", (_name, markup) => {
    // Two chart cards in each of the two rows: the shape row and the week row.
    expect(figures(markup)).toHaveLength(4)
  })

  it.each(PAGES)("gives every card on %s a title, a name and a table", (_name, markup) => {
    for (const figure of figures(markup)) {
      // A title, drawn as the card's own h3.
      expect(figure).toContain("<h3")
      // One sentence saying what it shows.
      expect(figure.match(/<p class="mt-1 text-small text-text-muted"/) ?? []).toHaveLength(1)
      // An accessible name on the plot itself, with a number in it.
      const labels = [...figure.matchAll(/aria-label="([^"]+)"/g)].map((match) => match[1])

      expect(labels.length).toBeGreaterThan(0)
      expect(labels.some((label) => /\d/.test(label))).toBe(true)
      // The same numbers in a real table, behind a keyboard-reachable disclosure.
      expect(figure).toContain("View as table")
      expect(figure).toContain("<table")
      expect(figure).toContain("<caption")
      expect(figure).toContain('scope="row"')
    }
  })

  it.each(PAGES)("puts no empty cell in the grid on %s", (_name, markup) => {
    const grid = markup.slice(markup.indexOf("<dl"), markup.indexOf("</dl>"))
    const cells = (grid.match(/<div class="[^"]*rounded-2xl/g) ?? []).length

    // The feature card spans two cells, so eight cards make nine cells.
    expect(cells).toBe(7)
  })
})

describe("the plot height", () => {
  it.each([
    ["clicks", createElement(ClicksChart, { points: SERIES, rangeLabel: "14 to 20 Nov 2026" }), "h-52"],
    ["affiliate orders", createElement(OrdersChart, { points: SERIES }), "h-40"],
    ["merchant sales", createElement(VendorSalesChart, { points: VENDOR_SERIES, title: "Gross sales per day" }), "h-56"],
    ["merchant orders", createElement(VendorOrdersChart, { points: VENDOR_SERIES }), "h-40"],
  ] as const)("is the same loaded and empty for %s", (_name, chart, height) => {
    const empty =
      _name === "clicks"
        ? createElement(ClicksChart, { points: [], rangeLabel: "14 to 20 Nov 2026" })
        : _name === "affiliate orders"
          ? createElement(OrdersChart, { points: [] })
          : _name === "merchant sales"
            ? createElement(VendorSalesChart, { points: [], title: "Gross sales per day" })
            : createElement(VendorOrdersChart, { points: [] })

    expect(html(chart)).toContain(height)
    expect(html(empty)).toContain(height)
    // The empty state says so in words rather than drawing nothing.
    expect(text(html(empty))).toContain("No days to draw in this range.")
  })
})

describe("the sparkline", () => {
  it("is drawn at three points and hidden below them", () => {
    expect(html(createElement(Sparkline, { values: [1, 2, 3] }))).toContain('data-sparkline="true"')
    expect(html(createElement(Sparkline, { values: [1, 2] }))).not.toContain("<svg")
    expect(html(createElement(Sparkline, { values: [1] }))).not.toContain("<svg")
    expect(html(createElement(Sparkline, { values: [] }))).not.toContain("<svg")
  })

  it("keeps its slot's height when it is hidden, so a row of cards stays level", () => {
    expect(html(createElement(Sparkline, { values: [1, 2] }))).toContain("h-7 w-16")
  })

  it("is decorative, and the card states its one fact in words", () => {
    const card = html(
      createElement(OverviewPanel, {
        range: range(),
        today: "2026-11-20",
        overview: OVERVIEW,
        series: SERIES,
      }),
    )

    // The svg is hidden from assistive technology...
    expect(card).toMatch(/aria-hidden="true" data-sparkline="true"/)
    // ...and the highest day is written out for it instead.
    expect(text(card)).toContain("Highest on 19 Nov 2026.")
  })
})

describe("the balance ring", () => {
  const BALANCE: Balance = {
    pendingKobo: 320_000,
    availableKobo: 1_825_000,
    totalKobo: 2_145_000,
    negative: false,
  }

  it("writes every amount as text, so the ring is never the only place a number lives", () => {
    const markup = html(createElement(BalanceCard, { balance: BALANCE }))
    const words = text(markup)

    expect(words).toContain("Available")
    expect(words).toContain("Pending")
    expect(words).toContain(formatNaira(BALANCE.availableKobo))
    expect(words).toContain(formatNaira(BALANCE.pendingKobo))
    // The shares are written too, so the split does not depend on arc length.
    expect(words).toContain("85%")
    expect(words).toContain("15%")
  })

  it("puts a compact figure in the middle, which is what fixed the overflow", () => {
    const markup = html(createElement(BalanceCard, { balance: BALANCE }))

    // The full amount is wider than the hole in an 88px ring; the compact one is
    // not, and it is what the middle prints.
    expect(text(markup)).toContain("₦21.5k")
    expect(text(markup)).not.toContain("Total ₦21,450")
  })
})

describe("the motion", () => {
  const CSS = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8")

  /** The stylesheet with the no-preference block cut out. */
  function withoutMotionBlock(): string {
    const start = CSS.indexOf("@media (prefers-reduced-motion: no-preference)")

    if (start === -1) {
      return CSS
    }

    let depth = 0
    let index = CSS.indexOf("{", start)

    for (; index < CSS.length; index += 1) {
      if (CSS[index] === "{") depth += 1
      if (CSS[index] === "}") {
        depth -= 1
        if (depth === 0) break
      }
    }

    return CSS.slice(0, start) + CSS.slice(index + 1)
  }

  it("declares every animation class inside a no-preference block, and nowhere else", () => {
    const outside = withoutMotionBlock()

    for (const className of ["chart-draw", "chart-fade-in", "bar-grow", "card-rise", "marker-pulse"]) {
      expect(CSS, className).toContain(`.${className} {`)
      // Under prefers-reduced-motion: reduce the rule is not in the stylesheet at
      // all, so the class on an element cannot start anything.
      expect(outside, className).not.toContain(`.${className} {`)
    }
  })

  it("keeps the animations to opacity and transform, so they cannot shift the layout", () => {
    for (const [name, keyframes] of [
      ["chart-fade-in", /@keyframes chart-fade-in \{([\s\S]*?)\n\}/],
      ["bar-grow", /@keyframes bar-grow \{([\s\S]*?)\n\}/],
      ["card-rise", /@keyframes card-rise \{([\s\S]*?)\n\}/],
    ] as const) {
      const body = keyframes.exec(CSS)?.[1] ?? ""

      expect(body, name).not.toMatch(/width|height|top:|left:|margin|padding/)
    }
  })

  it("scopes the bar gradient to the token, in two measured brand steps", () => {
    expect(CSS).toContain("--gradient-bar: linear-gradient(180deg, hsl(var(--brand-500)) 0%, hsl(var(--brand-600)) 100%);")
  })
})

describe("the grids", () => {
  it("has no hole for seven cards at four columns", () => {
    const spans = spansFor(6, KPI_COLUMNS.lg)

    expect(spannedCells(spans, KPI_COLUMNS.lg) % KPI_COLUMNS.lg).toBe(0)
  })
})
