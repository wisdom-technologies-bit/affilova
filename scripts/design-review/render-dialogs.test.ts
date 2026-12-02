import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, it, vi } from "vitest"

// The two marketplace dialogs, as review pages.
//
// A Radix dialog renders into a portal, and a portal renders nothing when there
// is no document to portal into, so a static page would otherwise show an empty
// screen where the dialog is. This file replaces only the portal and the two
// presentational primitives with equivalents that render in place; the panel, its
// overlay, its heading and its close button still come from
// components/ui/dialog, so the classes in the screenshot are the classes the
// product ships. No route is committed and no component was changed for this.
//
// Each page is the marketplace behind the dialog, so the screenshot shows what a
// person sees when they open it: the dimmed grid, and the dialog over it.

const navigation = vi.hoisted(() => ({ pathname: "/marketplace" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => navigation.pathname,
  redirect: vi.fn(),
}))

// Only the portal is replaced: it is the one piece that needs a document. The
// panel, the overlay, the heading and the close button are the real ones.
vi.mock("@radix-ui/react-dialog", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@radix-ui/react-dialog")

  return {
    ...actual,
    Portal: ({ children }: { children?: ReactNode }) => children,
  }
})

// Radix keeps its content out of the server render until it has mounted, which a
// static page never does. forceMount is the switch Radix provides for exactly
// that, and it is set here rather than in the component.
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

import { AccessRequestDialog } from "@/components/affiliate/access-request-dialog"
import { LinkCreationDialog } from "@/components/affiliate/link-creation-dialog"
import { MarketplaceResults } from "@/components/affiliate/marketplace-browser"
import { AppShell } from "@/components/app-shell/app-shell"
import { PageHeader } from "@/components/ds/page-header"
import type { MarketplaceItem } from "@/lib/affiliate/read-types"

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

const OUTPUT = join(process.cwd(), "docs/design-review/affiliate/html")

const PRODUCTS: MarketplaceItem[] = [
  {
    productId: "44444444-4444-4444-8444-444444444401",
    slug: "calm-notebook",
    title: "The Calm Notebook",
    shortDescription: "A lay-flat notebook for people who think on paper.",
    coverPublicId: null,
    vendorName: "Ada Press",
    categorySlug: "books",
    priceKobo: 850_000,
    commissionBps: 2_000,
    affiliateApproval: "open",
    myAccess: "approved",
    myLinkCount: 2,
  },
  {
    productId: "44444444-4444-4444-8444-444444444402",
    slug: "focus-planner",
    title: "The Focus Planner",
    shortDescription: "A twelve week planner with a weekly review built in.",
    coverPublicId: null,
    vendorName: "Ada Press",
    categorySlug: "books",
    priceKobo: 1_200_000,
    commissionBps: 3_000,
    affiliateApproval: "approval",
    myAccess: "none",
    myLinkCount: 0,
  },
  {
    productId: "44444444-4444-4444-8444-444444444403",
    slug: "invoice-templates",
    title: "Freelance invoice templates",
    shortDescription: "Eleven invoice layouts for small studios.",
    coverPublicId: null,
    vendorName: "Studio Kite",
    categorySlug: "templates",
    priceKobo: 450_000,
    commissionBps: 4_000,
    affiliateApproval: "approval",
    myAccess: "pending",
    myLinkCount: 0,
  },
]

const SUMMARY = {
  userId: "user-1",
  displayName: "Ada Okonkwo",
  email: "ada@example.com",
  roles: [{ role: "affiliate" as const, status: "active" as const }],
}

function page(children: ReactNode): string {
  return renderToStaticMarkup(
    createElement(AppShell, {
      app: "affiliate",
      roles: ["affiliate"],
      user: SUMMARY,
      children,
    }),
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

  writeFileSync(join(OUTPUT, `${name}.html`), html)
}

/** The marketplace behind the dialog, with the dialog over it. */
function behind(dialog: ReactNode): string {
  return page(
    createElement(
      "div",
      null,
      createElement(PageHeader, {
        title: "Marketplace",
        description:
          "Products from vendors who work with affiliates, with what each sale pays you and what it takes to promote it.",
        className: "mb-6",
      }),
      createElement(MarketplaceResults, {
        items: PRODUCTS,
        categories: [{ slug: "books", name: "Books" }],
        cloudName: null,
      }),
      dialog,
    ),
  )
}

describe.skipIf(process.env.SCREENS !== "1")("the marketplace dialogs", () => {
  it("writes one html file per dialog", () => {
    mkdirSync(OUTPUT, { recursive: true })
    copyAssets(OUTPUT)

    navigation.pathname = "/marketplace"

    writeScreen(
      "marketplace-access-dialog",
      "Request access",
      behind(
        createElement(AccessRequestDialog, {
          item: PRODUCTS[1],
          coverUrl: null,
          onClose: () => undefined,
          onRequested: () => undefined,
        }),
      ),
    )

    writeScreen(
      "marketplace-link-dialog",
      "Get a link",
      behind(
        createElement(LinkCreationDialog, {
          item: PRODUCTS[0],
          coverUrl: null,
          onClose: () => undefined,
        }),
      ),
    )
  })
})
