// @vitest-environment jsdom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { DateRangePicker } from "@/components/affiliate/date-range-picker"

// The date range popover, opened and closed rather than described.
//
// Four claims, and all four are behaviours:
//   1. it opens on the button and says so through aria-expanded;
//   2. Escape closes it and puts focus back on the button;
//   3. a click outside closes it, and a click inside does not;
//   4. the button names the range when a custom range is applied.
//
// The form itself is unchanged: the same GET, the same query parameters, the
// same preset. That is checked in the markup, because it is what makes the range
// survive a reload, a bookmark and a share.

const RANGE = { preset: "last7" as const, from: "2026-11-14", to: "2026-11-20" }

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

async function render(value: { preset: "last7" | "custom"; from: string; to: string } = RANGE): Promise<void> {
  await act(async () => {
    root.render(
      createElement(DateRangePicker, {
        value,
        basePath: "/analytics",
        params: { tab: "sub1" },
        today: "2026-11-20",
      }),
    )
  })
}

function trigger(): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>("button[aria-expanded]")

  if (button === null) {
    throw new Error("the picker did not render its button")
  }

  return button
}

function panel(): HTMLFormElement {
  const form = container.querySelector<HTMLFormElement>('form[role="dialog"]')

  if (form === null) {
    throw new Error("the picker did not render its panel")
  }

  return form
}

async function open(): Promise<void> {
  await act(async () => {
    trigger().dispatchEvent(new MouseEvent("click", { bubbles: true }))
  })
}

async function press(key: string): Promise<void> {
  await act(async () => {
    panel().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
}

describe("the date range popover", () => {
  it("starts closed, with the panel in the document but hidden", async () => {
    await render()

    expect(trigger().getAttribute("aria-expanded")).toBe("false")
    expect(trigger().getAttribute("aria-controls")).toBe(panel().id)
    expect(panel().className).toContain("hidden")
    // The form is server-rendered, so the page reads the same before any script.
    expect(panel().querySelector('input[name="preset"]')?.getAttribute("value")).toBe("custom")
    expect(panel().textContent).toContain("Apply range")
  })

  it("opens on the button, and moves focus to the first field", async () => {
    await render()
    await open()

    expect(trigger().getAttribute("aria-expanded")).toBe("true")
    expect(panel().className).not.toContain("hidden")
    expect(document.activeElement?.getAttribute("name")).toBe("from")
  })

  it("closes on Escape and puts focus back on the button", async () => {
    await render()
    await open()
    await press("Escape")

    expect(trigger().getAttribute("aria-expanded")).toBe("false")
    expect(document.activeElement).toBe(trigger())
  })

  it("closes on a click outside, and stays open on a click inside", async () => {
    await render()
    await open()

    await act(async () => {
      panel().dispatchEvent(new Event("pointerdown", { bubbles: true }))
    })
    expect(trigger().getAttribute("aria-expanded")).toBe("true")

    await act(async () => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
    })
    expect(trigger().getAttribute("aria-expanded")).toBe("false")
  })

  it("names the range on the button when a custom range is applied", async () => {
    await render({ preset: "custom", from: "2026-11-14", to: "2026-11-20" })

    expect(trigger().textContent).toContain("14 Nov to 20 Nov")
    expect(trigger().textContent).not.toContain("Custom range")
  })

  it("keeps the presets as links and the form as the same GET", async () => {
    await render()

    const hrefs = [...container.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"))

    expect(hrefs).toContain("/analytics?tab=sub1&preset=last7")
    expect(container.querySelector('a[aria-current="page"]')?.textContent).toBe("Last 7 days")
    expect(panel().getAttribute("method")).toBe("get")
    expect(panel().getAttribute("action")).toBe("/analytics")
    // The tab the page was on survives the range change.
    expect(panel().querySelector('input[name="tab"]')?.getAttribute("value")).toBe("sub1")
    expect(panel().querySelector('input[name="from"]')?.getAttribute("value")).toBe("2026-11-14")
    expect(panel().querySelector('input[name="to"]')?.getAttribute("value")).toBe("2026-11-20")
  })
})
