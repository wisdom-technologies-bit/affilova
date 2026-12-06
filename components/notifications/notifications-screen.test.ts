import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}))

import type { NotificationPreference, NotificationRow } from "@/lib/notifications/read-types"

import { NotificationsScreen } from "./notifications-screen"

// The full page.
//
// What a person gets: the count in a sentence, the two filters, the grouped list,
// a cursor that says "Load more", and a preferences section that offers exactly
// the kinds their roles can receive, with the mandatory ones explained instead of
// switchable.

const NOW = "2026-12-06T12:00:00.000Z"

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

function preference(overrides: Partial<NotificationPreference> = {}): NotificationPreference {
  return {
    kind: "vendor.sale",
    group: "Vendor",
    label: "A sale was made",
    description: "One of your products sold.",
    canDisable: true,
    mandatoryReason: null,
    inApp: true,
    email: true,
    ...overrides,
  }
}

function render(
  overrides: {
    rows?: readonly NotificationRow[]
    preferences?: readonly NotificationPreference[]
    nextCursor?: string | null
    unread?: number
  } = {},
): string {
  return renderToStaticMarkup(
    createElement(NotificationsScreen, {
      initial: {
        items: overrides.rows ?? [row()],
        nextCursor: overrides.nextCursor === undefined ? null : overrides.nextCursor,
        unread: overrides.unread ?? 1,
      },
      preferences: overrides.preferences ?? [preference()],
      nowIso: NOW,
    }),
  )
}

describe("the header", () => {
  it("says the count in a sentence, with the right plural", () => {
    expect(render({ unread: 1 })).toContain("1 unread notification.")
    expect(render({ unread: 3 })).toContain("3 unread notifications.")
    expect(render({ unread: 0 })).toContain("Nothing unread.")
  })

  it("offers All and Unread as pressed buttons, not colour alone", () => {
    const markup = render()

    expect(markup).toContain('aria-pressed="true"')
    expect(markup).toContain('aria-pressed="false"')
  })

  it("offers mark all as read", () => {
    expect(render({ unread: 2 })).toContain("Mark all as read")
  })
})

describe("the list", () => {
  it("groups the rows and links each one", () => {
    const markup = render()

    expect(markup).toContain("Today")
    expect(markup).toContain('href="/sales"')
  })

  it("shows an empty state that says what will appear here", () => {
    const markup = render({ rows: [], unread: 0 })

    expect(markup).toContain("Nothing here yet")
    expect(markup).toContain("Sales, payouts and review decisions show up here")
  })

  it("offers Load more only when there is a cursor", () => {
    expect(render({ nextCursor: null })).not.toContain("Load more")
    expect(render({ nextCursor: "2026-12-06T10:00:00.000Z" })).toContain("Load more")
  })
})

describe("preferences", () => {
  it("offers a switchable kind with both channels", () => {
    const markup = render()

    expect(markup).toContain("In-app")
    expect(markup).toContain("Email")
    expect(markup).toContain("A sale was made")
  })

  it("shows a mandatory kind as always on, with its reason", () => {
    const markup = render({
      preferences: [
        preference({
          kind: "affiliate.withdrawal_paid",
          group: "Affiliate",
          label: "A withdrawal was paid",
          description: "Money left your account.",
          canDisable: false,
          mandatoryReason: "It is about money, so it always arrives.",
        }),
      ],
    })

    expect(markup).toContain("Always on")
    expect(markup).toContain("It is about money, so it always arrives.")
    expect(markup).not.toContain("In-app")
  })

  it("groups the kinds under their heading", () => {
    const markup = render({
      preferences: [
        preference(),
        preference({
          kind: "staff.withdrawal_pending",
          group: "Staff",
          label: "A withdrawal is waiting for approval",
          description: "An affiliate asked for money.",
          canDisable: false,
          mandatoryReason: "It is about money, so it always arrives.",
        }),
      ],
    })

    expect(markup).toContain("Vendor")
    expect(markup).toContain("Staff")
  })

  it("says so when a person has no kinds at all", () => {
    expect(render({ preferences: [] })).toContain("Your account has no notification types yet.")
  })

  it("confirms a save in a live region", () => {
    expect(render()).toContain('aria-live="polite"')
  })
})
