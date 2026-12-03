import { readFileSync } from "node:fs"
import { join } from "node:path"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { generateMetadata, revalidate } from "../app/page"
import { stackedShareSegments } from "../components/charts/derive"
import { HomeSections } from "../components/public/home/home-sections"
import { PublicShell } from "../components/public/public-shell"
import { appUrl } from "../lib/identity/app-urls"
import { HOME_FAQ, homeClaims } from "../lib/public/home"
import { homeJsonLd } from "../lib/public/structured-data"
import { computeSplit } from "../lib/pricing/fees"
import { DEFAULT_SCENARIO, PRICING_RULES } from "../lib/pricing/rules"
import {
  COMMISSION_HOLD_DAYS,
  COMMISSION_RANGE_PERCENT,
  MIN_REFUND_WINDOW_HOURS,
  MIN_WITHDRAWAL_NAIRA,
  PLATFORM_FEE_PERCENT,
  WITHDRAWAL_FEE,
} from "../lib/site-config"

// appUrl reads the public environment, and this file asks it for the canonical
// URL. The values are the ones a deployment sets, and they are hoisted so they
// exist before any import runs: getPublicEnv caches its first answer, so setting
// them later would be too late.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APP_ENV = "production"
  process.env.NEXT_PUBLIC_APP_URL = "https://affilova.example"
  process.env.NEXT_PUBLIC_HOST_PUBLIC = "affilova.example"
  process.env.NEXT_PUBLIC_HOST_AFFILIATE = "affiliate.affilova.example"
  process.env.NEXT_PUBLIC_HOST_MERCHANT = "merchant.affilova.example"
  process.env.NEXT_PUBLIC_HOST_ACCOUNT = "account.affilova.example"
  process.env.NEXT_PUBLIC_HOST_ADMIN = "admin.affilova.example"
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co"
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key"
})

// The home page, checked as a page rather than as a set of components.
//
// Five things this file proves, each of which a screenshot cannot:
//
//   1. one h1, and a heading order that only steps down;
//   2. every number in the rendered text comes from a constant, from the example
//      lib/pricing/fees.ts computes, or from a numbered step. A typed-in
//      statistic fails here, which is the rule the copy is written under;
//   3. every claim on the page has a row in docs/public-claims.md, the register
//      that carries the file and line behind it. A sentence added to the page
//      without its proof fails here;
//   4. the structured data is the visible text, and the Organization block holds
//      only fields the repository can prove;
//   5. the marketplace strip shows products when the read returns them, shows
//      nothing when it returns none or fails, and never more than six.

const DOCS = join(__dirname, "..", "docs", "public-claims.md")

/** The page body, with no marketplace strip and no request data. */
function renderBody(): string {
  return renderToStaticMarkup(createElement(HomeSections, { marketplace: null }))
}

/** The same body inside the public shell, which is where the landmarks live. */
function renderPage(): string {
  return renderToStaticMarkup(
    createElement(
      PublicShell,
      { currentPath: "/", children: createElement(HomeSections, { marketplace: null }) },
    ),
  )
}

/** The page as a reader sees it: tags gone, entities decoded, whitespace folded. */
function text(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Numbers written as words in a sentence rather than computed from a constant.
 *
 * Only the step numerals: 01 to 04 are the position in a list, not a quantity,
 * and they come from HOME_STEPS rather than from a fee. Nothing else may appear
 * on the page without a constant behind it.
 */
const STEP_NUMERALS = ["01", "02", "03", "04"] as const

function allowedNumbers(): Set<string> {
  const allowed = new Set<string>()

  const add = (value: number) => {
    allowed.add(String(value))
    allowed.add(value.toLocaleString("en-NG"))
  }

  // The constants, read as the page reads them.
  add(PLATFORM_FEE_PERCENT)
  add(COMMISSION_RANGE_PERCENT.min)
  add(COMMISSION_RANGE_PERCENT.max)
  add(COMMISSION_HOLD_DAYS)
  add(MIN_REFUND_WINDOW_HOURS)
  add(MIN_WITHDRAWAL_NAIRA)
  add(WITHDRAWAL_FEE.percent)
  add(WITHDRAWAL_FEE.minNaira)
  add(WITHDRAWAL_FEE.capNaira)
  add(PRICING_RULES.priceMinKobo / 100)
  add(PRICING_RULES.priceMaxKobo / 100)
  add(DEFAULT_SCENARIO.commissionPercent)
  add(DEFAULT_SCENARIO.sales)

  // The example sale: the price, the three parts and the three shares.
  const split = computeSplit(DEFAULT_SCENARIO.priceNaira * 100, {
    platformFeeBps: PRICING_RULES.platformFeeBps,
    commissionBps: DEFAULT_SCENARIO.commissionPercent * 100,
    hasAffiliate: DEFAULT_SCENARIO.hasAffiliate,
  })

  add(DEFAULT_SCENARIO.priceNaira)
  add(split.vendorNetKobo / 100)
  add(split.affiliateCommissionKobo / 100)
  add(split.platformFeeKobo / 100)

  for (const segment of stackedShareSegments([
    { label: "Vendor keeps", amountKobo: split.vendorNetKobo },
    { label: "Affiliate commission", amountKobo: split.affiliateCommissionKobo },
    { label: "Affilova fee", amountKobo: split.platformFeeKobo },
  ])) {
    add(segment.percent)
  }

  // The year in the footer.
  add(new Date().getFullYear())

  for (const numeral of STEP_NUMERALS) {
    allowed.add(numeral)
  }

  return allowed
}

function numbersIn(pageText: string): string[] {
  return [...pageText.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((match) =>
    (match[0] ?? "").replace(/,/g, "").replace(/\.0+$/, ""),
  )
}

describe("the home page", () => {
  const html = renderBody()
  const pageText = text(html)

  it("has exactly one h1", () => {
    expect((html.match(/<h1[\s>]/g) ?? []).length).toBe(1)
  })

  it("steps down the heading levels without skipping one", () => {
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]))
    let previous = 0

    for (const level of levels) {
      expect(level, `h${level} after h${previous}`).toBeLessThanOrEqual(previous + 1)
      previous = level
    }
  })

  it("has the landmarks a page needs", () => {
    const page = renderPage()

    expect(page).toContain("<header")
    expect(page).toContain("<main")
    expect(page).toContain("<footer")
    expect(page).toContain("Skip to main content")
    expect((page.match(/aria-current="page"/g) ?? []).length).toBeGreaterThan(0)
  })

  it("shows no number that is not a constant, the computed example or a step", () => {
    const allowed = allowedNumbers()
    const unexpected = numbersIn(pageText).filter((value) => !allowed.has(value))

    expect(unexpected, `numbers with no source: ${unexpected.join(", ")}`).toEqual([])
  })

  it("says the true sentence about when commission is paid", () => {
    // The h1 is the one claim a reader will quote back, so it is asserted here:
    // the split runs when the order is paid (the commission credit is written
    // with available_at = paid_at + the hold), which is what "when they sell"
    // is allowed to mean.
    expect(pageText).toContain("Sell digital products. Pay affiliates when they sell.")
  })

  it("is a revalidated static page, not a per-request render", () => {
    const source = readFileSync(join(__dirname, "..", "app", "page.tsx"), "utf8")

    expect(revalidate).toBe(300)
    expect(source).toContain("export const revalidate = 300")
    expect(source).not.toMatch(/\bcookies\(\)/)
    expect(source).not.toMatch(/\bheaders\(\)/)
    expect(source).not.toMatch(/export const dynamic\s*=/)
  })
})

describe("the home page's claims", () => {
  it("has a register row for every sentence the page says", () => {
    const register = readFileSync(DOCS, "utf8")
    const missing = homeClaims()
      .filter((claim) => !register.includes(claim.text))
      .map((claim) => `[${claim.proof}] ${claim.text}`)

    expect(missing, `claims with no row in docs/public-claims.md:\n${missing.join("\n")}`).toEqual([])
  })

  it("renders every claim, so the register cannot describe a sentence the page dropped", () => {
    const pageText = text(renderBody())
    const absent = homeClaims()
      .filter((claim) => !pageText.includes(claim.text))
      .map((claim) => `[${claim.proof}] ${claim.text}`)

    expect(absent, `claims in the register that the page does not render:\n${absent.join("\n")}`).toEqual([])
  })
})

describe("the home page's structured data", () => {
  const blocks = homeJsonLd({
    url: appUrl("public", "/"),
    logoUrl: appUrl("public", "/icon-512.png"),
    email: "hello@affilova.com",
    faq: HOME_FAQ,
  })

  it("carries FAQ structured data that is the text on the page", () => {
    expect(blocks.faq["@type"]).toBe("FAQPage")
    expect(blocks.faq.mainEntity).toHaveLength(HOME_FAQ.length)

    const pageText = text(renderBody())

    blocks.faq.mainEntity.forEach((question, index) => {
      const source = HOME_FAQ[index]

      expect(question.name).toBe(source?.question)
      expect(question.acceptedAnswer.text).toBe(source?.answer)
      expect(pageText).toContain(source?.question ?? "")
      expect(pageText).toContain(source?.answer ?? "")
    })
  })

  it("describes the organization with verified fields only", () => {
    const organization = blocks.identity.find(
      (entry) => entry["@type"] === "Organization",
    ) as unknown as Record<string, unknown> | undefined
    const website = blocks.identity.find(
      (entry) => entry["@type"] === "WebSite",
    ) as unknown as Record<string, unknown> | undefined

    expect(organization).toBeDefined()
    expect(website).toBeDefined()

    // The whole set of keys, not a sample: a field added without a proof fails.
    expect(Object.keys(organization ?? {}).sort()).toEqual(
      ["@context", "@type", "email", "logo", "name", "url"].sort(),
    )
    expect(organization?.name).toBe("Affilova")
    expect(organization?.url).toBe(appUrl("public", "/"))
    expect(organization?.logo).toBe(appUrl("public", "/icon-512.png"))
    expect(organization?.email).toBe("hello@affilova.com")

    expect(Object.keys(website ?? {}).sort()).toEqual(["@context", "@type", "name", "url"].sort())
    expect(website?.name).toBe("Affilova")
    expect(website?.url).toBe(appUrl("public", "/"))
  })

  it("marks up no rating, review, offer or search action", () => {
    const html = JSON.stringify(blocks)

    expect(html).not.toContain("aggregateRating")
    expect(html).not.toContain('"Review"')
    expect(html).not.toContain("SearchAction")
    expect(html).not.toContain('"Offer"')
  })
})

describe("the home page's metadata", () => {
  it("carries a canonical on the public host and a plain description", async () => {
    const metadata = await generateMetadata()

    expect(metadata.alternates?.canonical).toBe(appUrl("public", "/"))
    expect(metadata.openGraph?.url).toBe(appUrl("public", "/"))
    expect(metadata.robots).toEqual({ index: true, follow: true })

    const description = String(metadata.description ?? "")

    expect(description.length).toBeGreaterThan(80)
    expect(description.length).toBeLessThanOrEqual(160)
    expect(description).not.toMatch(/premier|competitive|seamless|powerful|world-class/i)
    expect(String(metadata.title ?? "")).not.toMatch(/premier|competitive|seamless|powerful|world-class/i)
  })
})

describe("the marketplace strip", () => {
  afterEach(() => {
    vi.doUnmock("../lib/marketplace/cached")
    vi.resetModules()
  })

  /** Six products, in the shape the public query answers with. */
  function items(count: number) {
    return Array.from({ length: count }, (_, index) => ({
      productId: `0000000${index}-0000-4000-8000-00000000000${index}`,
      slug: `product-${index}`,
      title: `Product ${index}`,
      shortDescription: "A short description.",
      coverPublicId: null,
      priceKobo: 500_000,
      compareAtPriceKobo: null,
      categorySlug: "templates",
      categoryName: "Templates",
      vendorName: "Vendor",
      vendorSlug: "vendor",
    }))
  }

  async function renderStrip(answer: () => Promise<unknown>): Promise<string> {
    vi.resetModules()
    vi.doMock("../lib/marketplace/cached", () => ({
      getPlainMarketplacePage: answer,
      REVALIDATE_SECONDS: 300,
    }))

    const { HomeMarketplace } = await import("../components/public/home/home-marketplace")
    const element = await HomeMarketplace()

    return element === null ? "" : renderToStaticMarkup(element)
  }

  it("renders the products the read returned", async () => {
    const html = await renderStrip(async () => ({
      items: items(4),
      nextCursor: null,
      total: 4,
    }))

    expect(html).toContain("Live in the marketplace")
    expect(html).toContain("Product 0")
    expect(html).toContain("Product 3")
    expect((html.match(/<li /g) ?? []).length).toBe(4)
    // Every card links to a product route and to the vendor's store.
    expect(html).toContain('href="/p/product-0"')
    expect(html).toContain('href="/store/vendor"')
    expect(html).toContain('href="/marketplace"')
  })

  it("never shows more than six, however many the read returns", async () => {
    const html = await renderStrip(async () => ({
      items: items(24),
      nextCursor: null,
      total: 24,
    }))

    expect((html.match(/<li /g) ?? []).length).toBe(6)
    expect(html).toContain("Product 5")
    expect(html).not.toContain("Product 6")
  })

  it("renders no section at all when the read returns nothing", async () => {
    const html = await renderStrip(async () => ({ items: [], nextCursor: null, total: 0 }))

    expect(html).toBe("")
  })

  it("renders no section when the read answers null", async () => {
    expect(await renderStrip(async () => null)).toBe("")
  })

  it("renders no section and does not throw when the read fails", async () => {
    const html = await renderStrip(async () => {
      throw new Error("the database is unreachable")
    })

    expect(html).toBe("")
  })

  it("keeps the page renderable while the strip is absent", () => {
    const html = renderBody()

    expect(html).toContain("Sell digital products.")
    expect(html).toContain("Start with one product")
    expect(html).not.toContain("Live in the marketplace")
  })
})
