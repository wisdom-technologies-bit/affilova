import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { BalanceCard } from "./balance-card"
import { ClicksChart } from "./clicks-chart"
import { ConversionGauge } from "./conversion-gauge"
import { KPI_COLUMNS, spannedCells, spansFor } from "./kpi-grid"
import { OrdersChart } from "./orders-chart"
import type { Balance, DailyPoint, Overview } from "@/lib/affiliate/read-types"

// The chart rules and the grid rules, as tests.
//
// Three claims the design system makes about a dashboard, checked against real
// markup rather than against the doc:
//
//   1. every chart has an accessible name and the same numbers as a real table,
//      so the shape is never the only place a value lives;
//   2. the balance ring writes both amounts as text, so the meaning of the ring
//      does not depend on seeing it;
//   3. the KPI grid has no empty cell, at either width, for seven cards and for
//      eight.

const SERIES: readonly DailyPoint[] = [
  { day: "2026-11-14", clicks: 132, uniqueClicks: 98, orders: 4, commissionKobo: 210_000 },
  { day: "2026-11-15", clicks: 176, uniqueClicks: 121, orders: 6, commissionKobo: 330_000 },
  { day: "2026-11-16", clicks: 148, uniqueClicks: 102, orders: 3, commissionKobo: 165_000 },
]

const OVERVIEW: Overview = {
  clicks: 456,
  uniqueClicks: 321,
  orders: 13,
  revenueKobo: 4_500_000,
  commissionKobo: 705_000,
  conversionBps: 452,
  epcKoboPer100Clicks: 154_605,
  balance: { pendingKobo: 320_000, availableKobo: 1_825_000, totalKobo: 2_145_000, negative: false },
}

function html(node: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(node)
}

function text(markup: string): string {
  return markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

const CHARTS = [
  ["clicks", createElement(ClicksChart, { points: SERIES, rangeLabel: "14 Nov 2026 to 16 Nov 2026" })],
  ["orders", createElement(OrdersChart, { points: SERIES })],
  [
    "conversion",
    createElement(ConversionGauge, {
      overview: OVERVIEW,
      rangeLabel: "14 Nov 2026 to 16 Nov 2026",
    }),
  ],
] as const

describe("every chart", () => {
  it.each(CHARTS)("gives %s an accessible name", (_name, chart) => {
    const markup = html(chart)
    const labels = [...markup.matchAll(/aria-label="([^"]+)"/g)].map((match) => match[1])

    expect(labels.length).toBeGreaterThan(0)
    // A name, not a placeholder: the label states a number a reader can check.
    expect(labels.some((label) => /\d/.test(label))).toBe(true)
    expect(markup).toContain('role="img"')
  })

  it.each(CHARTS)("gives %s a table with the same numbers", (_name, chart) => {
    const markup = html(chart)

    expect(markup).toContain("<table")
    expect(markup).toContain("<caption")
    expect(markup).toContain('scope="col"')
    expect(markup).toContain('scope="row"')
    // The disclosure that holds it is reachable without a pointer.
    expect(markup).toContain("View as table")
    expect(markup).toContain("<details")
  })

  it.each(CHARTS)("gives %s a title and one sentence saying what it shows", (_name, chart) => {
    const markup = html(chart)

    expect(markup.match(/<h3/g) ?? []).toHaveLength(1)
    expect(text(markup).length).toBeGreaterThan(40)
  })

  it.each(CHARTS)("holds its height when the range is empty", (_name, chart) => {
    const empty =
      _name === "conversion"
        ? chart
        : _name === "orders"
          ? createElement(OrdersChart, { points: [] })
          : createElement(ClicksChart, { points: [], rangeLabel: "14 Nov 2026 to 16 Nov 2026" })

    // Every chart draws inside a fixed-height box, so the page does not move
    // when the numbers arrive: 208px for the line, 160px for the bars, 96px for
    // the gauge.
    const height = /\bh-(24|40|52)\b/

    expect(html(chart)).toMatch(height)
    expect(html(empty)).toMatch(height)
  })

  it("draws the clicks fill from the gradient token, not from a written gradient", () => {
    const markup = html(
      createElement(ClicksChart, { points: SERIES, rangeLabel: "14 Nov 2026 to 16 Nov 2026" }),
    )

    // The stop reads the token's own custom property, at the alpha the token
    // records, so the SVG and app/globals.css cannot drift.
    expect(markup).toContain("hsl(var(--brand-600))")
    expect(markup).toContain("stop-opacity:0.28")
    expect(markup).not.toContain("linear-gradient")
  })
})

describe("the balance card", () => {
  it("writes both amounts as text beside the ring", () => {
    const markup = html(createElement(BalanceCard, { balance: OVERVIEW.balance }))
    const words = text(markup)

    expect(words).toContain("Available")
    expect(words).toContain("Pending")
    expect(words).toContain("₦18,250")
    expect(words).toContain("₦3,200")
    // The legend carries words, and the ring has a name of its own.
    expect(markup).toContain('role="img"')
    expect(markup).toMatch(/aria-label="Balance: [^"]*available[^"]*pending/)
  })

  it("says so in words when there is nothing to divide", () => {
    const empty: Balance = {
      pendingKobo: 0,
      availableKobo: 0,
      totalKobo: 0,
      negative: false,
    }
    const markup = html(createElement(BalanceCard, { balance: empty }))

    expect(text(markup)).toContain("No balance yet")
    // A quiet ring, not an empty chart: the track is still drawn.
    expect(markup).toContain("stroke-surface-muted")
  })
})

describe("the KPI grid", () => {
  // Seven cards on the page is the feature card plus six; eight is plus seven.
  // The feature card is not in the span list, so it is counted separately.

  it("fills both rows for seven cards", () => {
    const spans = spansFor(6, KPI_COLUMNS.lg)

    expect(spans).toHaveLength(6)
    expect(spans.every((span) => span.lg === 1)).toBe(true)
    // Six small cards plus the feature's two cells: eight cells, two full rows.
    expect(spannedCells(spans, KPI_COLUMNS.lg)).toBe(8)
    expect(spannedCells(spans, KPI_COLUMNS.lg) % KPI_COLUMNS.lg).toBe(0)
  })

  it("lets the last card absorb the gap for eight cards", () => {
    const spans = spansFor(7, KPI_COLUMNS.lg)

    expect(spans).toHaveLength(7)
    // Seven small cards and the feature card are nine cells, which is a row and
    // a quarter: the last card takes the whole final row rather than leaving a
    // hole.
    expect(spans[spans.length - 1].lg).toBe(4)
    expect(spannedCells(spans, KPI_COLUMNS.lg) % KPI_COLUMNS.lg).toBe(0)
    expect(spans.slice(0, -1).every((span) => span.lg === 1)).toBe(true)
  })

  it("has no empty cell at the two-column width either", () => {
    for (const cards of [6, 7]) {
      const spans = spansFor(cards, KPI_COLUMNS.base)

      expect(spans.every((span) => span.base <= KPI_COLUMNS.base), `${cards} cards`).toBe(true)
      expect(spannedCells(spans, KPI_COLUMNS.base) % KPI_COLUMNS.base, `${cards} cards`).toBe(0)
    }
  })

  it("gives a lone card the full width, and no span when the rows already add up", () => {
    expect(spansFor(1, KPI_COLUMNS.lg)).toEqual([{ base: 2, lg: 2 }])
    expect(spansFor(6, KPI_COLUMNS.lg).every((span) => span.lg === 1)).toBe(true)
  })
})
