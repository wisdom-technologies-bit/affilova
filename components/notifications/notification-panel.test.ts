import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}))

import type { NotificationRow } from "@/lib/notifications/read-types"

import { NotificationPanel, type NotificationPanelProps } from "./notification-panel"

// The bell's panel, in every state it can be in.
//
// These are rendering tests, so they check what a person and a screen reader
// actually get: the four states, the two tabs, the grouping, the unread marker
// that is a word and not only a dot, the timestamps, and the footer link.

const NOW = new Date("2026-12-06T12:00:00.000Z")

function row(overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: "n-1",
    kind: "vendor.sale",
    title: "A sale was made",
    body: "canva templates, order afv-1001, ₦4,500.00.",
    href: "/sales",
    createdAt: "2026-12-06T11:00:00.000Z",
    readAt: null,
    ...overrides,
  }
}

function render(overrides: Partial<NotificationPanelProps> = {}): string {
  const props: NotificationPanelProps = {
    status: "ready",
    rows: [],
    tab: "all",
    onTabChange: () => undefined,
    onMarkAll: () => undefined,
    onMarkRead: () => undefined,
    onRetry: () => undefined,
    now: NOW,
    announcement: "",
    busy: false,
    ...overrides,
  }

  return renderToStaticMarkup(createElement(NotificationPanel, props))
}

describe("the loading state", () => {
  it("draws the same shape as a row, so the panel does not jump", () => {
    const markup = render({ status: "loading" })

    expect(markup).toContain('aria-busy="true"')
    expect(markup.match(/h-8 w-8/g)?.length).toBeGreaterThanOrEqual(3)
  })

  it("shows no empty message while it is loading", () => {
    expect(render({ status: "loading" })).not.toContain("Nothing here yet")
  })
})

describe("the error state", () => {
  it("says what happened and offers a retry", () => {
    const markup = render({ status: "error" })

    expect(markup).toContain("Could not load notifications")
    expect(markup).toContain("Try again")
  })

  it("does not pretend the list is empty", () => {
    expect(render({ status: "error" })).not.toContain("Nothing here yet")
  })
})

describe("the empty state", () => {
  it("says what will appear here, in one sentence", () => {
    const markup = render()

    expect(markup).toContain("Nothing here yet")
    expect(markup).toContain("Sales, payouts and review decisions show up here")
  })
})

describe("a list", () => {
  it("groups today's rows and older ones", () => {
    const markup = render({
      rows: [row(), row({ id: "n-2", createdAt: "2026-12-01T09:00:00.000Z" })],
    })

    expect(markup).toContain("Today")
    expect(markup).toContain("Earlier")
  })

  it("marks an unread row with a word as well as a dot", () => {
    const markup = render({ rows: [row()] })

    expect(markup).toContain('<span class="sr-only">Unread</span>')
  })

  it("does not mark a read row", () => {
    const markup = render({ rows: [row({ readAt: "2026-12-06T11:30:00.000Z" })] })

    // The tab is called Unread too, so the assertion is on the hidden word
    // beside the dot rather than on the bare word.
    expect(markup).not.toContain('<span class="sr-only">Unread</span>')
  })

  it("writes a relative time, with the Lagos clock in the title", () => {
    const markup = render({ rows: [row()] })

    expect(markup).toContain("1 hr ago")
    expect(markup).toContain('title="6 Dec 2026, 12:00"')
  })

  it("links the whole row to its screen", () => {
    const markup = render({ rows: [row()] })

    expect(markup).toContain('href="/sales"')
    expect(markup).toContain("data-notification-item")
  })

  it("gives every row a focusable target", () => {
    const markup = render({ rows: [row()] })

    expect(markup.match(/data-notification-item/g)).toHaveLength(1)
    expect(markup).toContain("focus-ring")
  })
})

describe("the tabs", () => {
  it("is a tab list with the current tab marked", () => {
    const markup = render()

    expect(markup).toContain('role="tablist"')
    expect(markup).toContain('aria-selected="true"')
    expect(markup).toContain('aria-selected="false"')
    expect(markup).toContain('role="tabpanel"')
  })

  it("shows only the unread rows on the Unread tab", () => {
    const markup = render({
      tab: "unread",
      rows: [row(), row({ id: "n-2", title: "A product was approved", readAt: "2026-12-06T10:00:00.000Z" })],
    })

    expect(markup).toContain("A sale was made")
    expect(markup).not.toContain("A product was approved")
  })

  it("says the Unread tab is empty when it is", () => {
    const markup = render({ tab: "unread", rows: [row({ readAt: "2026-12-06T10:00:00.000Z" })] })

    expect(markup).toContain("Nothing here yet")
  })
})

describe("the header and the footer", () => {
  it("offers mark all as read", () => {
    expect(render({ rows: [row()] })).toContain("Mark all as read")
  })

  it("disables mark all when nothing is unread", () => {
    expect(render({ rows: [row({ readAt: "2026-12-06T10:00:00.000Z" })] })).toContain("disabled")
  })

  it("links to the full page", () => {
    expect(render()).toContain('href="/notifications"')
    expect(render()).toContain("See all notifications")
  })

  it("announces politely, in a live region", () => {
    const markup = render({ announcement: "2 new notifications" })

    expect(markup).toContain('aria-live="polite"')
    expect(markup).toContain("2 new notifications")
  })
})
