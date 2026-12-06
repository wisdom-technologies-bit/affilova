import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { BellTrigger, badgeText, bellLabel } from "./bell-trigger"

// The bell button.
//
// The rules: a 44px target on every width, a count that is a number, a cap so a
// busy week cannot widen the topbar, and a name that says the count in words so a
// screen reader hears "Notifications, 3 unread" rather than "3".

function render(unread: number): string {
  return renderToStaticMarkup(createElement(BellTrigger, { unread }))
}

describe("the bell's accessible name", () => {
  it("says the count in words", () => {
    expect(bellLabel(0)).toBe("Notifications")
    expect(bellLabel(1)).toBe("Notifications, 1 unread")
    expect(bellLabel(37)).toBe("Notifications, 37 unread")
  })

  it("carries the name on the button", () => {
    expect(render(3)).toContain('aria-label="Notifications, 3 unread"')
    expect(render(0)).toContain('aria-label="Notifications"')
  })
})

describe("the badge", () => {
  it("is a number, capped at 99+", () => {
    expect(badgeText(0)).toBeNull()
    expect(badgeText(1)).toBe("1")
    expect(badgeText(99)).toBe("99")
    expect(badgeText(100)).toBe("99+")
    expect(badgeText(4200)).toBe("99+")
  })

  it("is drawn only when something is unread", () => {
    expect(render(0)).not.toContain("99+")
    expect(render(0)).not.toContain(">1<")
    expect(render(3)).toContain(">3<")
  })

  it("is hidden from a screen reader, because the name already says it", () => {
    const markup = render(3)

    expect(markup).toContain('aria-hidden="true"')
    expect(markup).toContain(">3<")
  })

  it("does not rely on colour alone: the number is text", () => {
    expect(render(7)).toContain(">7<")
  })
})

describe("the target", () => {
  it("is 44px, from the control token", () => {
    const markup = render(0)

    expect(markup).toContain("h-control-md")
    expect(markup).toContain("w-control-md")
  })

  it("is a button, not a link, because it opens a panel", () => {
    expect(render(0)).toContain("<button")
    expect(render(0)).not.toContain("<a ")
  })
})
