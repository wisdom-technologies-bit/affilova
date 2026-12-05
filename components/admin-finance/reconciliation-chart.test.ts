import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}))

import type { ReconciliationRunSummary } from "@/lib/admin/screen-types"

import { ReconciliationHistory, ReconciliationTable } from "./reconciliation-chart"

// The thirty-run history: the chart, the chips and the table behind the button.
//
// The chart is a client component, but its markup is static: the bars, the axis,
// the label and the table all render without a browser, which is what the
// design-review screenshots rely on.

function run(overrides: Partial<ReconciliationRunSummary> = {}): ReconciliationRunSummary {
  return {
    id: "run-1",
    runAt: "2026-12-04T23:30:00.000Z",
    runDate: "2026-12-04",
    diffKobo: BigInt(0),
    transactionsChecked: 42,
    mismatchesFound: 0,
    ...overrides,
  }
}

function render(runs: readonly ReconciliationRunSummary[]): string {
  return renderToStaticMarkup(createElement(ReconciliationHistory, { runs }))
}

describe("the chart", () => {
  it("plots one bar per run, oldest on the left", () => {
    const html = render([
      run({ id: "newer", runDate: "2026-12-04" }),
      run({ id: "older", runDate: "2026-12-03" }),
    ])

    expect(html).toContain('role="img"')
    // Two bars: each carries the bar-gradient or the accent class.
    expect((html.match(/bar-grow/g) ?? []).length).toBe(2)
    expect(html.indexOf("03 Dec 2026")).toBeLessThan(html.indexOf("04 Dec 2026"))
  })

  it("labels the chart with what it plots, in numbers", () => {
    const html = render([
      run({ id: "a", diffKobo: BigInt(-250000), mismatchesFound: 2 }),
      run({ id: "b", diffKobo: BigInt(120000) }),
    ])

    expect(html).toContain("Balance difference for the last 2 reconciliation runs")
    expect(html).toContain("₦1,200")
    expect(html).toContain("1 run found mismatches")
  })

  it("labels the zero line, so a bar's direction is never a guess", () => {
    const html = render([run({ diffKobo: BigInt(-100000) })])

    expect(html).toContain("No difference")
  })

  it("carries a keyboard hint and a live region for the reading", () => {
    const html = render([run()])

    expect(html).toContain("Use the left and right arrow keys")
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('tabindex="0"')
  })

  it("marks the runs that found something, in words", () => {
    const html = render([
      run({ id: "a", runDate: "2026-12-04", mismatchesFound: 3 }),
      run({ id: "b", runDate: "2026-12-03", mismatchesFound: 0 }),
    ])

    expect(html).toContain("Runs that found something to check")
    expect(html).toContain("04 Dec 2026:")
    expect(html).toContain("3 mismatches")
    expect(html).not.toContain("03 Dec 2026: 0 mismatches")
  })

  it("says so plainly when no run found anything", () => {
    expect(render([run(), run({ id: "b" })])).toContain(
      "Every run in this list found no mismatch.",
    )
  })

  it("offers the table, which holds the old columns", () => {
    const html = render([run()])

    expect(html).toContain("View as table")
    expect(html).toContain('aria-expanded="false"')
  })

  it("keeps the same height in the empty state", () => {
    const html = render([])

    expect(html).toContain("min-h-[22rem]")
    expect(html).toContain("No history yet")
  })

  it("keeps the same height while loading", () => {
    const html = renderToStaticMarkup(createElement(ReconciliationHistory, { runs: [], loading: true }))

    expect(html).toContain("min-h-[22rem]")
    expect(html).toContain("Loading the last 30 runs.")
  })
})

describe("the table alternative", () => {
  it("is the table the screen had before, with every column", () => {
    const html = renderToStaticMarkup(
      createElement(ReconciliationTable, {
        runs: [run({ diffKobo: BigInt(-150000), mismatchesFound: 2, transactionsChecked: 12 })],
      }),
    )

    expect(html).toContain("<table")
    expect(html).toContain("The last 30 reconciliation runs, newest first")
    for (const column of ["Day", "Difference", "Checked", "Mismatches"]) {
      expect(html).toContain(column)
    }
    expect(html).toContain("-₦1,500")
    expect(html).toContain("12")
  })

  it("says None rather than ₦0 when the day balanced", () => {
    const html = renderToStaticMarkup(createElement(ReconciliationTable, { runs: [run()] }))

    expect(html).toContain("None")
  })
})
