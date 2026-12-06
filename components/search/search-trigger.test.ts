import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { SearchTrigger, shortcutLabel } from "./search-trigger"

// The trigger in the topbar.
//
// It is an icon-only button below `sm`, so the accessible name is the whole
// thing: without it the control is a magnifier and nothing else. The shortcut
// hint is reserved from the first paint and filled after mount, which is what
// keeps the server and client markup identical and the bar from shifting.

describe("SearchTrigger", () => {
  it("is a button named Search, with the shortcut advertised to assistive tech", () => {
    const markup = renderToStaticMarkup(createElement(SearchTrigger, { onOpen: () => undefined }))

    expect(markup).toContain('aria-label="Search"')
    expect(markup).toContain('aria-keyshortcuts="Control+K Meta+K"')
    expect(markup).toContain("<button")
  })

  it("keeps a 44px target and the word Search for wide screens", () => {
    const markup = renderToStaticMarkup(createElement(SearchTrigger, { onOpen: () => undefined }))

    expect(markup).toContain("min-h-control-md")
    expect(markup).toContain(">Search</span>")
    expect(markup).toContain("hidden sm:inline")
  })

  it("reserves the hint's space but draws nothing before mount", () => {
    const markup = renderToStaticMarkup(createElement(SearchTrigger, { onOpen: () => undefined }))

    // The span is there with its width, and empty: no server/client mismatch and
    // no layout shift when the platform is known.
    expect(markup).toContain("min-w-[3.25rem]")
    expect(markup).not.toContain("⌘K")
    expect(markup).not.toContain("Ctrl K")
  })
})

describe("shortcutLabel", () => {
  it("reads the way the platform writes it", () => {
    expect(shortcutLabel(true)).toBe("⌘K")
    expect(shortcutLabel(false)).toBe("Ctrl K")
  })
})
