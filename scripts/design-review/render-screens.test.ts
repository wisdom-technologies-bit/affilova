import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// The design review pages.
//
// This renders each screen through the real components with fixed mock props and
// writes plain HTML files. A browser then screenshots those files at the two
// review sizes. No database, no session, no server action: what is being looked
// at is the layout, the empty and error words, and the states a person sees.
//
// It is skipped in the ordinary suite (SCREENS=1 turns it on) because it writes
// files; the screenshots themselves are committed under docs/design-review.

// The pathname the shell reads, so a screenshot of /products shows Products as
// the current section rather than Overview. The shell decides that from the
// visible path (components/app-shell/navigation.ts), so this is the one thing the
// review pages have to tell it.
const navigation = vi.hoisted(() => ({ pathname: "/" }))

// The marketplace cover is a Cloudinary URL in the product, which a page opened
// from disk cannot fetch. These fixtures map two product ids to the repository's
// own photographs instead, so a screenshot shows a covered card and a designed
// block side by side. The component is untouched: only the delivery function is
// replaced, and only in this file.
const media = vi.hoisted(() => ({ covers: {} as Record<string, string> }))

vi.mock("@/lib/affiliate/media", () => ({
  productCoverUrl: (publicId: string | null) =>
    publicId === null ? null : (media.covers[publicId] ?? null),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => navigation.pathname,
  redirect: vi.fn(),
}))

import { AppShell } from "@/components/app-shell/app-shell"
import { PageHeader } from "@/components/ds/page-header"
import { AnalyticsPanel } from "@/components/affiliate/analytics-panel"
import { CommissionsPanel } from "@/components/affiliate/commissions-panel"
import { JoinOutcome } from "@/components/affiliate/join-outcome"
import { LinksView } from "@/components/affiliate/links-view"
import { DateRangePicker } from "@/components/affiliate/date-range-picker"
import { MarketplaceBrowser } from "@/components/affiliate/marketplace-browser"
import { OverviewPanel } from "@/components/affiliate/overview-panel"
import { PerformanceTable } from "@/components/affiliate/performance-table"
import { RequestsTable } from "@/components/affiliate/requests-table"
import { InvitesPanel } from "@/components/affiliate/invites-panel"
import { VendorTabs } from "@/components/affiliate/vendor-tabs"
import { MerchantOverviewPanel } from "@/components/merchant/overview-panel"
import { ProductList } from "@/components/catalog/product-list"
import type { ProductSummary } from "@/lib/catalog/action-types"
import type {
  VendorDailyPoint,
  VendorOverview,
  VendorTopProduct,
} from "@/lib/merchant/types"
import type {
  AffiliateRequestRow,
  CommissionRow,
  DailyPoint,
  InviteRow,
  LinkStat,
  MarketplaceItem,
  Overview,
  VendorAffiliateRow,
} from "@/lib/affiliate/read-types"
import { resolveRange } from "@/lib/dates/lagos"

import { reviewAssertionScript } from "./assertions"
import { copyAssets, fontClass, reviewCss } from "./styles"

// The shell links to every app the account may open, so the public host map has
// to be present while these pages are rendered.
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

const NOW = new Date("2026-11-20T15:23:00.000Z")

function range() {
  const result = resolveRange({ preset: "last7" }, NOW)

  if (!result.ok) {
    throw new Error("the review range must resolve")
  }

  return result.range
}

const OVERVIEW: Overview = {
  clicks: 1284,
  uniqueClicks: 906,
  orders: 41,
  revenueKobo: 18_450_000,
  commissionKobo: 2_145_000,
  conversionBps: 452,
  epcKoboPer100Clicks: 167_056,
  balance: {
    pendingKobo: 320_000,
    availableKobo: 1_825_000,
    totalKobo: 2_145_000,
    negative: false,
  },
}

const SERIES: DailyPoint[] = [
  { day: "2026-11-14", clicks: 132, uniqueClicks: 98, orders: 4, commissionKobo: 210_000 },
  { day: "2026-11-15", clicks: 176, uniqueClicks: 121, orders: 6, commissionKobo: 330_000 },
  { day: "2026-11-16", clicks: 148, uniqueClicks: 102, orders: 3, commissionKobo: 165_000 },
  { day: "2026-11-17", clicks: 210, uniqueClicks: 149, orders: 7, commissionKobo: 390_000 },
  { day: "2026-11-18", clicks: 190, uniqueClicks: 133, orders: 5, commissionKobo: 285_000 },
  { day: "2026-11-19", clicks: 236, uniqueClicks: 161, orders: 9, commissionKobo: 465_000 },
  { day: "2026-11-20", clicks: 192, uniqueClicks: 142, orders: 7, commissionKobo: 300_000 },
]

const EMPTY_OVERVIEW: Overview = {
  clicks: 0,
  uniqueClicks: 0,
  orders: 0,
  revenueKobo: 0,
  commissionKobo: 0,
  conversionBps: 0,
  epcKoboPer100Clicks: 0,
  balance: { pendingKobo: 0, availableKobo: 0, totalKobo: 0, negative: false },
}

const PRODUCTS: MarketplaceItem[] = [
  {
    productId: "44444444-4444-4444-8444-444444444401",
    slug: "calm-notebook",
    title: "The Calm Notebook",
    shortDescription: "A lay-flat notebook for people who think on paper.",
    coverPublicId: "products/calm-notebook",
    vendorName: "Ada Press",
    categorySlug: "ebooks",
    priceKobo: 850_000,
    commissionBps: 2500,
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
    categorySlug: "ebooks",
    priceKobo: 1_200_000,
    commissionBps: 3000,
    affiliateApproval: "approval",
    myAccess: "none",
    myLinkCount: 0,
  },
  {
    productId: "44444444-4444-4444-8444-444444444403",
    slug: "invoice-templates",
    title: "Freelance invoice templates",
    shortDescription: "Eleven invoice layouts for small studios.",
    coverPublicId: "products/invoice-templates",
    vendorName: "Studio Kite",
    categorySlug: "business",
    priceKobo: 450_000,
    commissionBps: 4000,
    affiliateApproval: "approval",
    myAccess: "pending",
    myLinkCount: 0,
  },
  {
    productId: "44444444-4444-4444-8444-444444444404",
    slug: "quiet-mornings",
    title: "Quiet Mornings",
    shortDescription: "A short audio course on starting the day slowly.",
    coverPublicId: null,
    vendorName: "North Audio",
    categorySlug: "audio",
    priceKobo: 650_000,
    commissionBps: 3500,
    affiliateApproval: "invite",
    myAccess: "none",
    myLinkCount: 0,
  },
  {
    productId: "44444444-4444-4444-8444-444444444408",
    slug: "lagos-photo-pack",
    title: "Lagos street photo pack",
    shortDescription: "Forty photographs of the mainland, cleared for commercial use.",
    coverPublicId: "products/lagos-photo-pack",
    vendorName: "Mainland Studio",
    categorySlug: "graphics",
    priceKobo: 1_800_000,
    commissionBps: 1500,
    affiliateApproval: "open",
    myAccess: "none",
    myLinkCount: 0,
  },
  {
    productId: "44444444-4444-4444-8444-444444444409",
    slug: "shop-accounts",
    title: "Shop accounts for small traders",
    shortDescription: "A twelve page spreadsheet and a short guide to keeping the books.",
    coverPublicId: null,
    vendorName: "Kano Trade School",
    categorySlug: "business",
    priceKobo: 380_000,
    commissionBps: 4000,
    affiliateApproval: "approval",
    myAccess: "rejected",
    myLinkCount: 0,
  },
  {
    productId: "44444444-4444-4444-8444-444444444410",
    slug: "voice-warmups",
    title: "Ten minutes of voice warm-ups",
    shortDescription: "A recorded warm-up for people who talk for a living.",
    coverPublicId: "products/voice-warmups",
    vendorName: "North Audio",
    categorySlug: "audio",
    priceKobo: 520_000,
    commissionBps: 5000,
    affiliateApproval: "approval",
    myAccess: "blocked",
    myLinkCount: 0,
  },
]

const LINKS: LinkStat[] = [
  {
    linkId: "55555555-5555-4555-8555-555555555501",
    code: "clm7x2",
    alias: null,
    label: "Instagram story",
    productTitle: "The Calm Notebook",
    // The fixture has no Cloudinary account, so the covers it shows are the
    // repository's own photographs: a row with a real 56px thumbnail, and rows
    // without one, which is the two states the row has.
    coverUrl: "/images/photography/tablet-reading.jpg",
    status: "active",
    clicks: 812,
    uniqueClicks: 590,
    orders: 24,
    commissionKobo: 1_260_000,
  },
  {
    linkId: "55555555-5555-4555-8555-555555555502",
    code: "fcs9k1",
    alias: "focus-newsletter",
    label: "Newsletter",
    productTitle: "The Focus Planner",
    coverUrl: "/images/photography/creator-desk.jpg",
    status: "active",
    clicks: 322,
    uniqueClicks: 241,
    orders: 13,
    commissionKobo: 705_000,
  },
  {
    linkId: "55555555-5555-4555-8555-555555555503",
    code: "inv3r8",
    alias: null,
    label: "Old thread",
    productTitle: "Freelance invoice templates",
    coverUrl: null,
    status: "archived",
    clicks: 150,
    uniqueClicks: 75,
    orders: 4,
    commissionKobo: 180_000,
  },
]

const COMMISSIONS: CommissionRow[] = [
  {
    orderNumber: "AF-2041",
    productTitle: "The Calm Notebook",
    commissionKobo: 212_500,
    status: "paid",
    paidAt: "2026-11-19T09:12:00.000Z",
    availableAt: "2026-11-26T09:12:00.000Z",
  },
  {
    orderNumber: "AF-2038",
    productTitle: "The Focus Planner",
    commissionKobo: 360_000,
    status: "paid",
    paidAt: "2026-11-18T16:40:00.000Z",
    availableAt: "2026-11-25T16:40:00.000Z",
  },
  {
    orderNumber: "AF-2033",
    productTitle: "Freelance invoice templates",
    commissionKobo: 180_000,
    status: "refunded",
    paidAt: "2026-11-16T11:05:00.000Z",
    availableAt: null,
  },
]

const REQUESTS: AffiliateRequestRow[] = [
  {
    affiliateId: "66666666-6666-4666-8666-666666666601",
    username: "ada.writes",
    productId: "44444444-4444-4444-8444-444444444401",
    productTitle: "The Calm Notebook",
    status: "pending",
    note: "I write a weekly newsletter about notebooks to 4,000 readers.",
    requestedAt: "2026-11-19T08:20:00.000Z",
  },
  {
    affiliateId: "66666666-6666-4666-8666-666666666602",
    username: "kite.studio",
    productId: "44444444-4444-4444-8444-444444444402",
    productTitle: "The Focus Planner",
    status: "pending",
    note: null,
    requestedAt: "2026-11-18T15:02:00.000Z",
  },
]

const PERFORMANCE: VendorAffiliateRow[] = [
  {
    affiliateId: "66666666-6666-4666-8666-666666666601",
    username: "ada.writes",
    clicks: 812,
    uniqueClicks: 590,
    orders: 24,
    revenueKobo: 20_400_000,
    commissionKobo: 5_100_000,
  },
  {
    affiliateId: "66666666-6666-4666-8666-666666666602",
    username: "kite.studio",
    clicks: 322,
    uniqueClicks: 241,
    orders: 13,
    revenueKobo: 15_600_000,
    commissionKobo: 4_680_000,
  },
]

const INVITES: InviteRow[] = [
  {
    id: "88888888-8888-4888-8888-888888888801",
    productTitle: "The Calm Notebook",
    maxUses: 5,
    uses: 2,
    expiresAt: "2026-12-04T09:00:00.000Z",
    revokedAt: null,
    createdAt: "2026-11-19T09:00:00.000Z",
  },
  {
    id: "88888888-8888-4888-8888-888888888802",
    productTitle: "The Focus Planner",
    maxUses: 1,
    uses: 1,
    expiresAt: "2026-11-30T09:00:00.000Z",
    revokedAt: null,
    createdAt: "2026-11-14T09:00:00.000Z",
  },
]

const VENDOR_OVERVIEW: VendorOverview = {
  orders: 41,
  grossKobo: 18_450_000,
  vendorNetKobo: 15_867_000,
  platformFeeKobo: 1_845_000,
  affiliateCommissionKobo: 738_000,
  affiliateOrders: 12,
  refundsCount: 2,
  refundsKobo: 900_000,
  refundRateBps: 488,
  pendingKobo: 3_120_000,
  availableKobo: 12_747_000,
}

const VENDOR_SERIES: VendorDailyPoint[] = [
  { day: "2026-11-14", orders: 4, grossKobo: 1_800_000, vendorNetKobo: 1_548_000 },
  { day: "2026-11-15", orders: 6, grossKobo: 2_650_000, vendorNetKobo: 2_279_000 },
  { day: "2026-11-16", orders: 3, grossKobo: 1_350_000, vendorNetKobo: 1_161_000 },
  { day: "2026-11-17", orders: 7, grossKobo: 3_100_000, vendorNetKobo: 2_666_000 },
  { day: "2026-11-18", orders: 5, grossKobo: 2_250_000, vendorNetKobo: 1_935_000 },
  { day: "2026-11-19", orders: 9, grossKobo: 4_600_000, vendorNetKobo: 3_956_000 },
  { day: "2026-11-20", orders: 7, grossKobo: 2_700_000, vendorNetKobo: 2_322_000 },
]

const VENDOR_PRODUCTS: VendorTopProduct[] = [
  {
    productId: "44444444-4444-4444-8444-444444444401",
    title: "The Calm Notebook",
    orders: 18,
    grossKobo: 7_650_000,
    refunds: 1,
  },
  {
    productId: "44444444-4444-4444-8444-444444444402",
    title: "The Focus Planner",
    orders: 12,
    grossKobo: 6_000_000,
    refunds: 0,
  },
  {
    productId: "44444444-4444-4444-8444-444444444403",
    title: "Freelance invoice templates",
    orders: 8,
    grossKobo: 3_600_000,
    refunds: 1,
  },
  {
    productId: "44444444-4444-4444-8444-444444444404",
    title: "Quiet Mornings",
    orders: 3,
    grossKobo: 1_200_000,
    refunds: 0,
  },
]

const VENDOR_PRODUCT_ROWS: ProductSummary[] = [
  {
    id: "44444444-4444-4444-8444-444444444401",
    title: "The Calm Notebook",
    slug: "calm-notebook",
    shortDescription: "A lay-flat notebook for people who think on paper.",
    priceKobo: 850_000,
    currency: "NGN",
    status: "live",
    submittedAt: "2026-11-10T09:00:00.000Z",
    publishedAt: "2026-11-12T09:00:00.000Z",
    createdAt: "2026-11-09T09:00:00.000Z",
    updatedAt: "2026-11-19T09:00:00.000Z",
    rejectReason: null,
  },
  {
    id: "44444444-4444-4444-8444-444444444402",
    title: "The Focus Planner",
    slug: "focus-planner",
    shortDescription: "A twelve week planner with a weekly review built in.",
    priceKobo: 1_200_000,
    currency: "NGN",
    status: "draft",
    submittedAt: null,
    publishedAt: null,
    createdAt: "2026-11-14T09:00:00.000Z",
    updatedAt: "2026-11-18T09:00:00.000Z",
    rejectReason: null,
  },
  {
    id: "44444444-4444-4444-8444-444444444403",
    title: "Freelance invoice templates",
    slug: "invoice-templates",
    shortDescription: "Eleven invoice layouts for small studios.",
    priceKobo: 450_000,
    currency: "NGN",
    status: "submitted",
    submittedAt: "2026-11-17T09:00:00.000Z",
    publishedAt: null,
    createdAt: "2026-11-13T09:00:00.000Z",
    updatedAt: "2026-11-17T09:00:00.000Z",
    rejectReason: null,
  },
  {
    id: "44444444-4444-4444-8444-444444444404",
    title: "Quiet Mornings",
    slug: "quiet-mornings",
    shortDescription: "A short audio course on starting the day slowly.",
    priceKobo: 650_000,
    currency: "NGN",
    status: "paused",
    submittedAt: "2026-11-08T09:00:00.000Z",
    publishedAt: "2026-11-09T09:00:00.000Z",
    createdAt: "2026-11-06T09:00:00.000Z",
    updatedAt: "2026-11-16T09:00:00.000Z",
    rejectReason: null,
  },
  {
    id: "44444444-4444-4444-8444-444444444405",
    title: "The complete twelve-week programme for people who sell digital products to a very specific audience",
    slug: "twelve-week-programme",
    shortDescription: "The whole calendar in one place.",
    priceKobo: 2_400_000,
    currency: "NGN",
    status: "rejected",
    submittedAt: "2026-11-15T09:00:00.000Z",
    publishedAt: null,
    createdAt: "2026-11-11T09:00:00.000Z",
    updatedAt: "2026-11-15T09:00:00.000Z",
    rejectReason: "The cover image shows a price that does not match the listing.",
  },
  {
    id: "44444444-4444-4444-8444-444444444406",
    title: "Studio accounting kit",
    slug: "studio-accounting-kit",
    shortDescription: "Spreadsheets for a small studio's year.",
    priceKobo: 1_900_000,
    currency: "NGN",
    status: "archived",
    submittedAt: "2026-10-02T09:00:00.000Z",
    publishedAt: "2026-10-04T09:00:00.000Z",
    createdAt: "2026-10-01T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
    rejectReason: null,
  },
]

/**
 * Cover images for the review pages only.
 *
 * The products read returns no cover URL, and the top-products read returns none
 * either, so in the product every card draws the designed block. These fixtures
 * hand four of the six products, and two of the four top products, one of the
 * repository's own photographs, so a screenshot shows both states at once. No
 * query and no field was added for it.
 */
const PRODUCT_COVERS: Readonly<Record<string, string>> = {
  "44444444-4444-4444-8444-444444444401": "/images/photography/dashboard-promo.jpg",
  "44444444-4444-4444-8444-444444444402": "/images/photography/auth-main.jpg",
  "44444444-4444-4444-8444-444444444403": "/images/photography/dashboard-promo.jpg",
  "44444444-4444-4444-8444-444444444405": "/images/photography/auth-main.jpg",
}

const SUMMARY = {
  userId: "user-1",
  displayName: "Ada Okonkwo",
  email: "ada@example.com",
  roles: [{ role: "affiliate" as const, status: "active" as const }],
}

function page(app: "affiliate" | "merchant", children: ReactNode): string {
  return renderToStaticMarkup(
    createElement(AppShell, {
      app,
      roles: app === "affiliate" ? ["affiliate"] : ["vendor"],
      user: SUMMARY,
      children,
    }),
  )
}

const STYLES = reviewCss()
const FONT_CLASS = fontClass(STYLES)

function document(title: string, body: string): string {
  return `<!doctype html>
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
}

function writeScreen(name: string, title: string, body: string): void {
  // The shell points at /brand/..., which is a server path. These files are
  // opened straight from disk, so the logo is rewritten to the copy beside them.
  const html = document(title, body)
    .replaceAll('src="/brand/', 'src="./brand/')
    .replaceAll('src="/images/', 'src="./images/')

  writeFileSync(join(OUTPUT, `${name}.html`), html)
}

/**
 * Every stylesheet the build emitted, with the self-hosted fonts inlined and the
 * class that defines --font-inter handed back with it. See ./styles.ts: without
 * both, the page renders in the browser's default serif and a screenshot of it
 * would be a lie about the product.
 */

describe.skipIf(process.env.SCREENS !== "1")("the affiliate screens", () => {
  it("writes one html file per screen", () => {
    mkdirSync(OUTPUT, { recursive: true })
    copyAssets(OUTPUT)

    navigation.pathname = "/"

    navigation.pathname = "/"

    writeScreen(
      "overview",
      "Overview",
      page(
        "affiliate",
        createElement(
          "div",
          null,
          createElement(PageHeader, {
            title: "Overview",
            className: "mb-6",
            actions: createElement(DateRangePicker, { value: range(), basePath: "/", today: "2026-11-20" }),
          }),
          createElement(
            "div",
            { className: "mt-6" },
            createElement(OverviewPanel, {
              range: range(),
              today: "2026-11-20",
              overview: OVERVIEW,
              series: SERIES,
            }),
          ),
        ),
      ),
    )

    // The other three states of the same page, with the same header.
    for (const [name, props] of [
      [
        "overview-empty",
        { overview: EMPTY_OVERVIEW, series: [] },
      ],
      [
        "overview-loading",
        { overview: null, series: [], loading: true },
      ],
      [
        "overview-error",
        { overview: null, series: [], error: "The numbers could not be loaded just now." },
      ],
    ] as const) {
      writeScreen(
        name,
        "Overview",
        page(
          "affiliate",
          createElement(
            "div",
            null,
            createElement(PageHeader, {
              title: "Overview",
              className: "mb-6",
              actions: createElement(DateRangePicker, { value: range(), basePath: "/", today: "2026-11-20" }),
            }),
            createElement(
              "div",
              { className: "mt-6" },
              createElement(OverviewPanel, {
                range: range(),
                today: "2026-11-20",
                ...props,
              }),
            ),
          ),
        ),
      )
    }

    // The affiliate overview with the reading cursor on a day, which is the only
    // way to capture a hover state from a page that has no script.
    navigation.pathname = "/"

    writeScreen(
      "overview-cursor",
      "Overview",
      page(
        "affiliate",
        createElement(
          "div",
          null,
          createElement(PageHeader, {
            title: "Overview",
            className: "mb-6",
            actions: createElement(DateRangePicker, { value: range(), basePath: "/", today: "2026-11-20" }),
          }),
          createElement(
            "div",
            { className: "mt-6" },
            createElement(OverviewPanel, {
              range: range(),
              today: "2026-11-20",
              overview: OVERVIEW,
              series: SERIES,
              chartCursor: 5,
            }),
          ),
        ),
      ),
    )

    // The merchant overview, in its four states, with the range in the header.
    for (const [name, props] of [
      [
        "merchant-overview",
        { overview: VENDOR_OVERVIEW, series: VENDOR_SERIES, topProducts: VENDOR_PRODUCTS },
      ],
      [
        "merchant-overview-empty",
        {
          overview: {
            ...VENDOR_OVERVIEW,
            orders: 0,
            grossKobo: 0,
            vendorNetKobo: 0,
            platformFeeKobo: 0,
            affiliateCommissionKobo: 0,
            affiliateOrders: 0,
            refundsCount: 0,
            refundsKobo: 0,
            refundRateBps: 0,
            pendingKobo: 0,
            availableKobo: 0,
          },
          series: [],
          topProducts: [],
        },
      ],
      ["merchant-overview-loading", { overview: null, series: [], topProducts: [], loading: true }],
      [
        "merchant-overview-error",
        {
          overview: VENDOR_OVERVIEW,
          series: VENDOR_SERIES,
          topProducts: VENDOR_PRODUCTS,
          error: "The numbers could not be loaded just now.",
        },
      ],
    ] as const) {
      writeScreen(
        name,
        "Overview",
        page(
          "merchant",
          createElement(
            "div",
            null,
            createElement(PageHeader, {
              title: "Overview",
              description: "What your products earned, and what happened inside the range.",
              className: "mb-6",
              actions: createElement(DateRangePicker, { value: range(), basePath: "/", today: "2026-11-20" }),
            }),
            createElement(
              "div",
              { className: "mt-6" },
              createElement(MerchantOverviewPanel, {
                range: range(),
                today: "2026-11-20",
                covers: PRODUCT_COVERS,
                ...props,
              }),
            ),
          ),
        ),
      )
    }

    // The products list, in its four states. The shell is told the visible path
    // is /products, so the sidebar marks Products rather than Overview.
    navigation.pathname = "/products"

    for (const [name, props] of [
      ["merchant-products", { initialItems: VENDOR_PRODUCT_ROWS, initialCursor: "cursor-2" }],
      ["merchant-products-empty", { initialItems: [], initialCursor: null }],
      ["merchant-products-loading", { initialItems: [], initialCursor: null, loading: true }],
      [
        "merchant-products-error",
        {
          initialItems: [],
          initialCursor: null,
          initialError: "Your products could not be loaded just now.",
        },
      ],
    ] as const) {
      writeScreen(
        name,
        "Products",
        page(
          "merchant",
          createElement(
            "div",
            null,
            createElement(PageHeader, {
              title: "Products",
              description: "Everything you sell, from the first draft to the products in the marketplace.",
              className: "mb-6",
              actions: createElement(
                "a",
                {
                  href: "/products/new",
                  className:
                    "focus-ring inline-flex h-control-md items-center rounded-control bg-brand-600 px-5 text-dense font-medium text-background transition-colors duration-150 hover:bg-brand-700",
                },
                "New product",
              ),
            }),
            createElement(
              "div",
              { className: "mt-6" },
              createElement(ProductList, {
                status: "all",
                initialError: null,
                covers: PRODUCT_COVERS,
                ...props,
              }),
            ),
          ),
        ),
      )
    }

    // The marketplace, in its five states. The shell is told the visible path is
    // /marketplace, so the sidebar marks Marketplace. Two of the seven products
    // are handed one of the repository's own photographs by the delivery stub
    // above, so the grid shows a covered card and a designed block side by side,
    // and the seven access states are all on screen at once.
    navigation.pathname = "/marketplace"

    media.covers = {
      "products/calm-notebook": "/images/photography/dashboard-promo.jpg",
      "products/invoice-templates": "/images/photography/auth-secondary.jpg",
      "products/lagos-photo-pack": "/images/photography/auth-main.jpg",
    }

    // The catalogue's own categories, so the designed blocks a coverless product
    // draws carry the tint the map gives that shelf rather than a derived one.
    const MARKETPLACE_CATEGORIES = [
      { slug: "ebooks", name: "eBooks" },
      { slug: "business", name: "Business" },
      { slug: "audio", name: "Audio" },
      { slug: "graphics", name: "Graphics" },
    ]

    const marketplaceScreen = (browserProps: Record<string, unknown>): string =>
      page(
        "affiliate",
        createElement(
          "div",
          null,
          createElement(PageHeader, {
            title: "Marketplace",
            description:
              "Products from vendors who work with affiliates, with what each sale pays you and what it takes to promote it.",
            className: "mb-6",
          }),
          createElement(MarketplaceBrowser, {
            initialPage: { items: PRODUCTS, nextCursor: "next-page" },
            initialError: null,
            initialFilters: { q: "", category: "", minCommissionBps: 0, sort: "newest" },
            categories: MARKETPLACE_CATEGORIES,
            cloudName: null,
            ...browserProps,
          }),
        ),
      )

    for (const [name, props] of [
      ["marketplace", {}],
      [
        "marketplace-filtered",
        {
          initialFilters: { q: "", category: "ebooks", minCommissionBps: 2000, sort: "commission" },
        },
      ],
      ["marketplace-loading", { initialPage: { items: [], nextCursor: null }, loading: true }],
      // Two empties, because they are two facts: a filter that matched nothing,
      // and a marketplace with nothing live in it.
      [
        "marketplace-empty",
        {
          initialPage: { items: [], nextCursor: null },
          initialFilters: { q: "keto", category: "", minCommissionBps: 0, sort: "newest" },
        },
      ],
      ["marketplace-whole-empty", { initialPage: { items: [], nextCursor: null } }],
      [
        "marketplace-error",
        {
          initialPage: { items: [], nextCursor: null },
          initialError: "The marketplace could not be loaded just now.",
        },
      ],
    ] as const) {
      writeScreen(name, "Marketplace", marketplaceScreen(props))
    }

    // My links, in its four states, with /my-links as the visible path.
    navigation.pathname = "/my-links"

    const linksScreen = (viewProps: Record<string, unknown>): string =>
      page(
        "affiliate",
        createElement(
          "div",
          null,
          createElement(PageHeader, {
            title: "My links",
            description: "Every link you have made, with the numbers it recorded in the selected days.",
            className: "mb-6",
          }),
          createElement(LinksView, {
            initialPage: { items: LINKS, nextCursor: null },
            initialError: null,
            from: range().from,
            to: range().to,
            ...viewProps,
          }),
        ),
      )

    for (const [name, props] of [
      ["my-links", {}],
      ["my-links-empty", { initialPage: { items: [], nextCursor: null } }],
      ["my-links-loading", { initialPage: { items: [], nextCursor: null }, loading: true }],
      [
        "my-links-error",
        {
          initialPage: { items: [], nextCursor: null },
          initialError: "Your links could not be loaded just now.",
        },
      ],
    ] as const) {
      writeScreen(name, "My links", linksScreen(props))
    }

    navigation.pathname = "/earnings"

    writeScreen(
      "earnings",
      "Earnings",
      page(
        "affiliate",
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Earnings" }),
          createElement(CommissionsPanel, {
            initialPage: { items: COMMISSIONS, nextCursor: null },
            initialError: null,
            balance: OVERVIEW.balance,
            holdDays: 7,
          }),
        ),
      ),
    )

    navigation.pathname = "/analytics"

    writeScreen(
      "analytics",
      "Analytics",
      page(
        "affiliate",
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Analytics" }),
          createElement(AnalyticsPanel, {
            range: range(),
            today: "2026-11-20",
            tab: "sub1",
            overview: OVERVIEW,
            linkStats: [],
            breakdown: [
              { label: "instagram", clicks: 812, uniqueClicks: 590, orders: 24, commissionKobo: 1_260_000 },
              { label: "newsletter", clicks: 322, uniqueClicks: 241, orders: 13, commissionKobo: 705_000 },
              { label: "Not set", clicks: 150, uniqueClicks: 75, orders: 4, commissionKobo: 180_000 },
            ],
          }),
        ),
      ),
    )

    navigation.pathname = "/affiliates"

    writeScreen(
      "vendor-requests",
      "Affiliates: requests",
      page(
        "merchant",
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Affiliates" }),
          createElement(VendorTabs, { tab: "requests" }),
          createElement(
            "div",
            { className: "mt-4" },
            createElement(RequestsTable, { requests: REQUESTS, showActions: true }),
          ),
        ),
      ),
    )

    navigation.pathname = "/affiliates"

    writeScreen(
      "vendor-performance",
      "Affiliates: performance",
      page(
        "merchant",
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Affiliates" }),
          createElement(VendorTabs, { tab: "performance" }),
          createElement(
            "div",
            { className: "mt-4" },
            createElement(PerformanceTable, { rows: PERFORMANCE }),
          ),
        ),
      ),
    )

    navigation.pathname = "/affiliates"

    writeScreen(
      "vendor-invites",
      "Affiliates: invites",
      page(
        "merchant",
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Affiliates" }),
          createElement(VendorTabs, { tab: "invites" }),
          createElement(
            "div",
            { className: "mt-4" },
            createElement(InvitesPanel, {
              invites: INVITES,
              products: [{ id: "44444444-4444-4444-8444-444444444401", title: "The Calm Notebook" }],
              initialError: null,
            }),
          ),
        ),
      ),
    )

    writeScreen(
      "join",
      "Join",
      renderToStaticMarkup(
        createElement(JoinOutcome, {
          outcome: { ok: true, productTitle: "The Calm Notebook" },
          affiliateUrl: "https://affiliates.affilova.example.com/",
        }),
      ),
    )

    // The stylesheet is the build's own, with the fonts inlined: a page that
    // renders without it would look nothing like the product.
    expect(STYLES.length).toBeGreaterThan(1000)
    expect(STYLES).toContain("@font-face")
    expect(FONT_CLASS).not.toBe("")
  })
})
