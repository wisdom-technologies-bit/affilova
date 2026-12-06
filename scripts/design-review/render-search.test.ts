import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, it, vi } from "vitest"

// The command palette and the notification centre, as review pages.
//
// A Radix dialog renders into a portal, and a portal renders nothing when there
// is no document to portal into. This file replaces only the portal and forces
// the content to mount, exactly as scripts/design-review/render-dialogs.test.ts
// does; the panel, its overlay and its close button still come from
// components/ui/dialog, and the palette inside is the real PaletteView with the
// real classes. Nothing was changed in a component to make a screenshot possible.
//
// Each page is the dashboard behind the palette, so the picture shows what a
// person sees: the dimmed page and the palette over it.

const navigation = vi.hoisted(() => ({ pathname: "/products" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => navigation.pathname,
  redirect: vi.fn(),
}))

// The shell's own search entry is not what this page is about: it renders a
// second, closed palette in the topbar, and with the portal mocked and
// forceMount on, that copy mounts too and is measured alongside the one under
// review. Rendering nothing for it keeps the page to one palette.
vi.mock("@/components/search/search-entry", () => ({
  SearchEntry: () => null,
}))

vi.mock("@radix-ui/react-dialog", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@radix-ui/react-dialog")

  return {
    ...actual,
    Portal: ({ children }: { children?: ReactNode }) => children,
  }
})

vi.mock("@/components/ui/dialog", async () => {
  const actual = await vi.importActual<typeof import("@/components/ui/dialog")>(
    "@/components/ui/dialog",
  )
  const Content = actual.DialogContent

  return {
    ...actual,
    DialogContent: (props: Record<string, unknown>) =>
      createElement(Content as never, { ...props, forceMount: true }),
  }
})

import { AppShell } from "@/components/app-shell/app-shell"
import { PageHeader } from "@/components/ds/page-header"
import { MagnifyingGlass } from "@/components/ds/icons"
import { NotificationsScreen } from "@/components/notifications/notifications-screen"
import { PALETTE_CLOSE_CLASS, PALETTE_PANEL_CLASS } from "@/components/search/palette"
import { PaletteView, type PaletteItem, type PaletteSection } from "@/components/search/palette-view"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import type { NotificationPreference, NotificationRow } from "@/lib/notifications/read-types"

import { reviewAssertionScript } from "./assertions"
import { copyAssets, fontClass, reviewCss } from "./styles"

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

const OUTPUT = join(process.cwd(), "docs/design-review/notifications-search/html")

const SUMMARY = {
  userId: "user-1",
  displayName: "Ada Okonkwo",
  email: "ada@example.com",
  roles: [{ role: "vendor" as const, status: "active" as const }],
}

function page(children: ReactNode): string {
  return renderToStaticMarkup(
    createElement(AppShell, { app: "merchant", roles: ["vendor"], user: SUMMARY, children }),
  )
}

const STYLES = reviewCss()
const FONT_CLASS = fontClass(STYLES)

function writeScreen(name: string, title: string, body: string): void {
  const html = `<!doctype html>
<html lang="en" class="${FONT_CLASS}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style id="review-style">${STYLES}</style>
${reviewAssertionScript()}
</head>
<body class="bg-background text-foreground font-sans antialiased">${body}</body>
</html>`
    .replaceAll('src="/brand/', 'src="./brand/')
    .replaceAll('src="/images/', 'src="./images/')
    // React preloads the topbar logo, and a preload is a href, not a src.
    .replaceAll('href="/brand/', 'href="./brand/')
    .replaceAll('href="/images/', 'href="./images/')
    // The logo also arrives as a url() inside the inlined stylesheet.
    .replaceAll("url(/brand/", "url(./brand/")
    .replaceAll("url(/images/", "url(./images/")

  writeFileSync(join(OUTPUT, `${name}.html`), html)
}

/** The products page behind the palette. */
function behind(children: ReactNode): string {
  return page(
    createElement(
      "div",
      null,
      createElement(PageHeader, {
        title: "Products",
        description: "Everything you sell, one status at a time.",
        className: "mb-6",
      }),
      children,
    ),
  )
}

function icon(): ReactNode {
  return createElement(MagnifyingGlass, { size: "sm" })
}

function item(overrides: Partial<PaletteItem>): PaletteItem {
  return {
    id: "merchant:page:/products",
    title: "Products",
    subtitle: "",
    href: "/products",
    icon: icon(),
    hint: "Page",
    ...overrides,
  }
}

const PAGES: PaletteSection = {
  key: "pages",
  label: "Pages",
  items: [
    item({ id: "p1", title: "Products", href: "/products" }),
    item({ id: "p2", title: "Sales", href: "/sales" }),
    item({ id: "p3", title: "Affiliates", href: "/affiliates" }),
    item({ id: "p4", title: "Analytics", href: "/analytics" }),
    item({ id: "p5", title: "Store", href: "/store" }),
  ],
}

const ACTIONS: PaletteSection = {
  key: "actions",
  label: "Actions",
  items: [
    item({ id: "a1", title: "New product", href: "/products/new", hint: "Action" }),
    item({ id: "a2", title: "Copy store link", href: null, hint: "Action" }),
  ],
}

const RECENT: PaletteSection = {
  key: "recent",
  label: "Recent",
  items: [
    item({ id: "r1", title: "Sales", href: "/sales" }),
    item({ id: "r2", title: "Products", href: "/products" }),
  ],
}

const RESULTS: PaletteSection = {
  key: "result:my_products",
  label: "My products",
  items: [
    item({ id: "res1", title: "Lagos travel guide", subtitle: "live", href: "/products/1", hint: "My products" }),
    item({ id: "res2", title: "Lagos photo pack", subtitle: "submitted", href: "/products/2", hint: "My products" }),
  ],
}

/**
 * The palette, as an element.
 *
 * It returns the element and not a rendered string on purpose: `behind()` puts it
 * among other children, and React escapes a string child, so a pre-rendered
 * palette arrived as visible angle brackets instead of a panel. The panel only
 * exists once something renders the tree.
 */
function palette(props: Parameters<typeof PaletteView>[0]): ReactNode {
  return createElement(
    Dialog,
    { open: true },
    createElement(
      DialogContent,
      {
        "aria-describedby": undefined,
        // The product's own classes, not a copy: see PALETTE_PANEL_CLASS.
        className: PALETTE_PANEL_CLASS,
        closeClassName: PALETTE_CLOSE_CLASS,
      },
      createElement(DialogTitle, { className: "sr-only" }, "Search"),
      createElement(PaletteView, props),
    ),
  )
}

const noop = (): void => undefined

describe.skipIf(process.env.SCREENS !== "1")("the palette and the notification centre", () => {
  it("writes one html file per screen", () => {
    mkdirSync(OUTPUT, { recursive: true })
    copyAssets(OUTPUT)

    navigation.pathname = "/products"

    // The palette as it opens: recent, pages, actions.
    writeScreen(
      "palette",
      "Search",
      behind(
        palette({
          query: "",
          onQueryChange: noop,
          onSelect: noop,
          sections: [RECENT, PAGES, ACTIONS],
          status: "idle",
          liveMessage: "",
          ai: null,
          hasRecent: true,
          onClearRecent: noop,
        }),
      ),
    )

    // A query with results from the caller's own records.
    writeScreen(
      "palette-results",
      "Search",
      behind(
        palette({
          query: "lagos",
          onQueryChange: noop,
          onSelect: noop,
          sections: [PAGES, ACTIONS, RESULTS],
          status: "ready",
          liveMessage: "2 results",
          ai: null,
          hasRecent: true,
        }),
      ),
    )

    // Nothing matched.
    writeScreen(
      "palette-empty",
      "Search",
      behind(
        palette({
          query: "zzzz",
          onQueryChange: noop,
          onSelect: noop,
          sections: [{ key: "pages", label: "Pages", items: [] }],
          status: "ready",
          liveMessage: "No results",
          ai: null,
          hasRecent: false,
        }),
      ),
    )

    // Offline: what still works, said plainly.
    writeScreen(
      "palette-offline",
      "Search",
      behind(
        palette({
          query: "lagos",
          onQueryChange: noop,
          onSelect: noop,
          sections: [PAGES, ACTIONS],
          status: "offline",
          liveMessage: "",
          ai: null,
          hasRecent: false,
        }),
      ),
    )

    // The plain-English row, with the chips it understood.
    writeScreen(
      "palette-ai",
      "Search",
      behind(
        palette({
          query: "live products with commission over thirty percent",
          onQueryChange: noop,
          onSelect: noop,
          sections: [PAGES, ACTIONS, RESULTS],
          status: "ready",
          liveMessage: "2 results",
          ai: {
            state: "ok",
            chips: [
              { key: "status", label: "Status: live" },
              { key: "min", label: "Commission at least 30%" },
            ],
          },
          hasRecent: false,
          onShowAiResults: noop,
          onRemoveChip: noop,
        }),
      ),
    )

    // The notification centre, with rows.
    const nowIso = "2026-12-06T12:00:00.000Z"

    const rows: NotificationRow[] = [
      {
        id: "n1",
        kind: "vendor.sale",
        title: "A sale was made",
        body: "Lagos travel guide, order AFV-1001, ₦4,500.00.",
        href: "/sales",
        createdAt: "2026-12-06T11:40:00.000Z",
        readAt: null,
      },
      {
        id: "n2",
        kind: "vendor.refund_requested",
        title: "A refund was requested",
        body: "Lagos travel guide, order AFV-1002, ₦4,500.00.",
        href: "/sales?tab=refunds",
        createdAt: "2026-12-06T09:15:00.000Z",
        readAt: null,
      },
      {
        id: "n3",
        kind: "vendor.product_approved",
        title: "A product was approved",
        body: "Lagos travel guide is live.",
        href: "/products",
        createdAt: "2026-12-05T18:00:00.000Z",
        readAt: "2026-12-05T18:05:00.000Z",
      },
    ]

    const preferences: NotificationPreference[] = [
      {
        kind: "vendor.sale",
        label: "Sales",
        description: "When one of your products sells.",
        group: "Money",
        inApp: true,
        email: true,
        canDisable: false,
        mandatoryReason: "Money: a sale is always told to you.",
      },
      {
        kind: "vendor.refund_requested",
        label: "Refund requests",
        description: "When a buyer asks for their money back.",
        group: "Money",
        inApp: true,
        email: true,
        canDisable: false,
        mandatoryReason: "Money: a refund request is always told to you.",
      },
      {
        kind: "vendor.product_approved",
        label: "Product reviews",
        description: "When a product is approved or rejected.",
        group: "Catalog",
        inApp: true,
        email: false,
        canDisable: true,
        mandatoryReason: null,
      },
    ]

    writeScreen(
      "notifications",
      "Notifications",
      page(
        createElement(NotificationsScreen, {
          initial: { items: rows, nextCursor: null, unread: 2 },
          preferences,
          nowIso,
        }),
      ),
    )

    writeScreen(
      "notifications-empty",
      "Notifications",
      page(
        createElement(NotificationsScreen, {
          initial: { items: [], nextCursor: null, unread: 0 },
          preferences,
          nowIso,
        }),
      ),
    )
  })
})
