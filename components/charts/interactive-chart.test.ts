// @vitest-environment jsdom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { ClicksChart } from "@/components/affiliate/clicks-chart"
import { InteractiveChart } from "@/components/charts/interactive-chart"
import { moveCursor } from "@/components/charts/chart-cursor"
import type { DailyPoint } from "@/lib/affiliate/read-types"

// The interactive chart layer, driven rather than described.
//
// The design system claims four things about a chart in this pass, and each of
// them is a behaviour rather than a class name, so each is checked by pressing
// the key and reading the page:
//
//   1. one tab stop, and the arrow keys walk the days inside it;
//   2. the tooltip names the day and every series value, in the chart's unit;
//   3. the day under the cursor is announced through a polite live region, so a
//      screen reader hears the same fact a sighted reader sees;
//   4. the same numbers are in a real table in the disclosure.
//
// The DOM is jsdom: no layout, so the pointer's snapping is checked as
// arithmetic in chart-cursor.test.ts and the pointer itself in a real browser.

const SERIES: readonly DailyPoint[] = [
  { day: "2026-11-14", clicks: 132, uniqueClicks: 98, orders: 4, commissionKobo: 210_000 },
  { day: "2026-11-15", clicks: 176, uniqueClicks: 121, orders: 6, commissionKobo: 330_000 },
  { day: "2026-11-16", clicks: 148, uniqueClicks: 102, orders: 3, commissionKobo: 165_000 },
]

const DAYS = SERIES.map((point) => point.day)

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
})

async function render(node: ReturnType<typeof createElement>): Promise<void> {
  await act(async () => {
    root.render(node)
  })
}

function plot(): HTMLElement {
  const element = container.querySelector<HTMLElement>('[role="img"]')

  if (element === null) {
    throw new Error("the chart did not render a plot")
  }

  return element
}

function live(): string {
  return container.querySelector('[aria-live="polite"]')?.textContent ?? ""
}

async function press(key: string): Promise<void> {
  await act(async () => {
    plot().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
}

async function focus(): Promise<void> {
  await act(async () => {
    plot().focus()
  })
}

function chart(initialIndex: number | null = null) {
  return createElement(InteractiveChart, {
    days: DAYS,
    series: [
      { name: "Clicks", kind: "count", values: SERIES.map((point) => point.clicks) },
      { name: "Unique clicks", kind: "count", values: SERIES.map((point) => point.uniqueClicks) },
    ],
    detail: [{ name: "Commission", kind: "money", values: SERIES.map((point) => point.commissionKobo) }],
    variant: "area",
    heightClass: "h-52",
    label: "Clicks per day: 456 clicks over 3 days. The busiest day was 15 Nov 2026 with 176 clicks.",
    initialIndex,
  })
}

describe("the interactive chart", () => {
  it("is one tab stop with a name and the keyboard instructions", async () => {
    await render(chart())

    const element = plot()

    expect(element.getAttribute("tabindex")).toBe("0")
    expect(element.getAttribute("aria-label")).toContain("456 clicks")
    expect(element.getAttribute("aria-describedby")).not.toBeNull()
    // The instructions are real text, wired to the plot rather than floating.
    const hint = document.getElementById(element.getAttribute("aria-describedby") ?? "")

    expect(hint?.textContent).toContain("left and right arrow keys")
  })

  it("says nothing until the chart is read", async () => {
    await render(chart())

    expect(live()).toBe("")
    expect(container.textContent).not.toContain("14 Nov 2026. Clicks")
  })

  it("starts on the last day when it takes focus, and announces it", async () => {
    await render(chart())
    await focus()

    expect(live()).toBe("16 Nov 2026. Clicks 148. Unique clicks 102. Commission ₦1,650.")
  })

  it("walks the days with the arrow keys, and stops at each end", async () => {
    await render(chart())
    await focus()

    await press("ArrowLeft")
    expect(live()).toContain("15 Nov 2026. Clicks 176")

    await press("ArrowLeft")
    expect(live()).toContain("14 Nov 2026. Clicks 132")

    // The first day is the end of the range: it does not wrap to the last one.
    await press("ArrowLeft")
    expect(live()).toContain("14 Nov 2026")

    await press("ArrowRight")
    expect(live()).toContain("15 Nov 2026")

    await press("End")
    expect(live()).toContain("16 Nov 2026")

    await press("ArrowRight")
    expect(live()).toContain("16 Nov 2026")

    await press("Home")
    expect(live()).toContain("14 Nov 2026")
  })

  it("clears the reading on Escape", async () => {
    await render(chart())
    await focus()
    expect(live()).not.toBe("")

    await press("Escape")

    expect(live()).toBe("")
    expect(container.textContent).not.toContain("Unique clicks 102")
  })

  it("draws the tooltip with the day and every value, in words and numbers", async () => {
    await render(chart(1))

    const tooltip = container.querySelector<HTMLElement>(".shadow-overlay")

    expect(tooltip).not.toBeNull()
    expect(tooltip?.textContent).toContain("15 Nov 2026")
    expect(tooltip?.textContent).toContain("Clicks")
    expect(tooltip?.textContent).toContain("176")
    expect(tooltip?.textContent).toContain("Unique clicks")
    expect(tooltip?.textContent).toContain("121")
    // Money is formatted as money, not as a raw kobo count.
    expect(tooltip?.textContent).toContain("₦3,300")
    // The tooltip is decoration: the live region carries the same sentence.
    expect(tooltip?.getAttribute("aria-hidden")).toBe("true")
  })

  it("clamps the tooltip inside the plot instead of centring it off the edge", async () => {
    await render(chart(0))

    const tooltip = container.querySelector<HTMLElement>(".shadow-overlay")

    expect(tooltip?.style.left).toContain("clamp(0px,")
    expect(tooltip?.style.left).toContain("100% - var(--tip-w)")
  })

  it("marks every series at the day under the cursor", async () => {
    await render(chart(2))

    // Two plotted series, so two filled markers, each positioned by percentage.
    const markers = [...container.querySelectorAll<HTMLElement>(".rounded-full")].filter(
      (element) => element.style.backgroundColor !== "",
    )

    expect(markers).toHaveLength(2)
    // The third of three days: the centre of its slot, not the right edge.
    expect(markers.every((marker) => marker.style.left.startsWith("83.33"))).toBe(true)
  })

  it("draws four or five labelled ticks on a y axis in the chart's unit", async () => {
    await render(chart())

    const axis = [...container.querySelectorAll<HTMLElement>(".tabular.absolute")].map(
      (element) => element.textContent,
    )

    // The clicks series peaks at 176, so the axis is 0..200 in fives, ascending.
    expect(axis).toEqual(["0", "50", "100", "150", "200"])
  })
})

describe("the chart in its frame", () => {
  it("keeps the same numbers in a real table behind the disclosure", async () => {
    await render(createElement(ClicksChart, { points: SERIES, rangeLabel: "14 Nov 2026 to 16 Nov 2026" }))

    expect(container.textContent).toContain("View as table")
    expect(container.querySelector("table caption")?.textContent).toContain("Clicks and unique clicks")
    expect(container.querySelectorAll("tbody tr")).toHaveLength(3)
    expect(container.textContent).toContain("14 Nov 2026")
    expect(container.textContent).toContain("132")
    expect(container.textContent).toContain("98")
  })
})

describe("the cursor arithmetic", () => {
  it("clamps at both ends and clears on Escape", () => {
    expect(moveCursor(null, "ArrowRight", 7)).toBe(0)
    expect(moveCursor(null, "ArrowLeft", 7)).toBe(6)
    expect(moveCursor(6, "ArrowRight", 7)).toBe(6)
    expect(moveCursor(0, "ArrowLeft", 7)).toBe(0)
    expect(moveCursor(3, "Home", 7)).toBe(0)
    expect(moveCursor(3, "End", 7)).toBe(6)
    expect(moveCursor(3, "Escape", 7)).toBeNull()
    // A key the chart does not claim leaves the cursor where it was.
    expect(moveCursor(3, "Tab", 7)).toBe(3)
    // An empty range has nothing to read.
    expect(moveCursor(3, "ArrowRight", 0)).toBeNull()
  })
})
