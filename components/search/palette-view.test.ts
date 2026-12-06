import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { MagnifyingGlass } from "@/components/ds/icons"

import { PaletteView, type PaletteItem, type PaletteSection, type PaletteViewProps } from "./palette-view"

// The palette, in every state it can be in.
//
// Rendering tests, so they check what a person and a screen reader get: the empty
// state, the loading state, the error state, the offline state, the grouped
// results with their headings, the live region that announces the count, the AI
// row with its chips and its disclosure, and the footer's keyboard hints.

const noop = (): void => undefined

function item(overrides: Partial<PaletteItem> = {}): PaletteItem {
  return {
    id: "merchant:page:/products",
    title: "Products",
    subtitle: "",
    href: "/products",
    icon: createElement(MagnifyingGlass),
    hint: "Page",
    ...overrides,
  }
}

function render(overrides: Partial<PaletteViewProps> = {}): string {
  const sections: readonly PaletteSection[] = [
    { key: "pages", label: "Pages", items: [item()] },
    { key: "actions", label: "Actions", items: [item({ id: "a", title: "New product", href: "/products/new", hint: "Action" })] },
  ]

  const props: PaletteViewProps = {
    query: "",
    onQueryChange: noop,
    onSelect: noop,
    sections,
    status: "idle",
    liveMessage: "",
    ai: null,
    hasRecent: false,
    ...overrides,
  }

  return renderToStaticMarkup(createElement(PaletteView, props))
}

describe("PaletteView", () => {
  it("gives the input an accessible name and the list a label, so it is a search, not a box", () => {
    const markup = render()

    expect(markup).toContain('aria-label="Search"')
    // cmdk names the list itself; what matters is that it has a name and that the
    // input is the combobox that owns it.
    expect(markup).toContain('aria-label="Suggestions"')
    expect(markup).toContain('aria-expanded="true"')
    expect(markup).toContain('placeholder="Search pages, actions and your records"')
  })

  it("draws the sections with their headings", () => {
    const markup = render()

    expect(markup).toContain(">Pages<")
    expect(markup).toContain(">Actions<")
    expect(markup).toContain("New product")
  })

  it("shows the footer's keyboard hints", () => {
    const markup = render()

    expect(markup).toContain("to move")
    expect(markup).toContain("to open")
    expect(markup).toContain("to close")
    expect(markup).toContain(">Esc<")
  })

  it("says nothing matched when a real query returns nothing", () => {
    const markup = render({ query: "zzz", sections: [{ key: "pages", label: "Pages", items: [] }] })

    expect(markup).toContain("Nothing matched")
  })

  it("does not say nothing matched before anybody has typed", () => {
    const markup = render({ query: "", sections: [{ key: "pages", label: "Pages", items: [] }] })

    expect(markup).not.toContain("Nothing matched")
  })

  it("says it is searching while a source is still answering", () => {
    const markup = render({ status: "loading", query: "lag" })

    expect(markup).toContain("Searching your records")
    expect(markup).toContain('aria-busy="true"')
  })

  it("says search is unavailable without pretending the pages are gone", () => {
    const markup = render({ status: "error" })

    expect(markup).toContain("Search is unavailable right now")
    expect(markup).toContain("pages and actions still work")
  })

  it("says it is offline, and says what still works", () => {
    const markup = render({ status: "offline" })

    expect(markup).toContain("You are offline")
    expect(markup).toContain("need a connection")
  })

  it("announces the result count politely, in a live region", () => {
    const markup = render({ liveMessage: "5 results" })

    expect(markup).toContain('aria-live="polite"')
    expect(markup).toContain("5 results")
  })

  it("offers to clear the history only when there is one", () => {
    expect(
      render({
        hasRecent: true,
        onClearRecent: noop,
        sections: [{ key: "recent", label: "Recent", items: [item()] }],
      }),
    ).toContain("Clear recent searches")
    expect(render({ hasRecent: false })).not.toContain("Clear recent searches")
  })

  it("shows the interpreted filters as chips, with a way to remove each one", () => {
    const markup = render({
      ai: { state: "ok", chips: [{ key: "min", label: "Commission at least 30%" }] },
      onShowAiResults: noop,
      onRemoveChip: noop,
    })

    expect(markup).toContain("Filters I understood")
    expect(markup).toContain("Commission at least 30%")
    expect(markup).toContain("Show results")
    expect(markup).toContain('aria-label="Remove Commission at least 30%"')
  })

  it("says where the question goes before anybody presses Show results", () => {
    const markup = render({ ai: { state: "ok", chips: [{ key: "q", label: "Search: lagos" }] } })

    expect(markup).toContain("sent to Groq")
    expect(markup).toContain("Nothing else is shared")
  })

  it("shows the fallback sentence when the filters could not be read", () => {
    const markup = render({
      ai: { state: "failed", message: "I could not turn that into filters, so I searched for it instead" },
    })

    expect(markup).toContain("so I searched for it instead")
    expect(markup).not.toContain("Show results")
  })

  it("draws no AI section at all when the row is not offered", () => {
    const markup = render({ ai: null })

    expect(markup).not.toContain("Ask in plain English")
  })
})
