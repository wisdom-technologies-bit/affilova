import { readFileSync } from "node:fs"
import { join } from "node:path"

import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import ForAffiliatesPage from "../app/for-affiliates/page"
import ForVendorsPage from "../app/for-vendors/page"
import PricingPage from "../app/pricing/page"
import { stackedShareSegments } from "../components/charts/derive"
import { MAX_SALES } from "../lib/pricing/calculator"
import { computeSplit, computeWithdrawalFee } from "../lib/pricing/fees"
import { DEFAULT_SCENARIO, PRICING_RULES } from "../lib/pricing/rules"
import { AFFILIATE_FAQ, PRICING_FAQ, VENDOR_FAQ, type FaqItem } from "../lib/public/faq"
import {
  COMMISSION_HOLD_DAYS,
  COMMISSION_RANGE_PERCENT,
  MIN_REFUND_WINDOW_HOURS,
  LEGAL,
  MIN_WITHDRAWAL_NAIRA,
  PLATFORM_FEE_PERCENT,
  WITHDRAWAL_FEE,
} from "../lib/site-config"

// The three public pages, checked as pages rather than as components.
//
// Four things this file proves, each of which a screenshot cannot:
//
//   1. every page has exactly one h1 and a heading order that only steps down;
//   2. every number in the rendered text comes from a constant, from an example
//      computed by lib/pricing/fees.ts, or from the short list of prose numbers
//      documented below. A typed-in statistic fails here;
//   3. the structured data is the visible text, not a second copy of it;
//   4. the pages read the constants: change PLATFORM_FEE_PERCENT and the
//      rendered fee changes with it.

function render(page: () => ReactElement): string {
  return renderToStaticMarkup(createElement(page))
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
 * Numbers written as words in a sentence, not computed from a constant.
 *
 * Each one is a fact with a line in docs/public-claims.md, and each is listed
 * here so that adding a new one is a deliberate act rather than a typo nobody
 * notices. Nothing else may appear on the three pages.
 */
const PROSE_NUMBERS: ReadonlyMap<string, string> = new Map([
  // The unique-click window: "the same link has not seen the same visitor in the
  // previous 30 minutes" (lib/affiliate/definitions.ts:24, and the interval in
  // 20261118000200_affiliate_tracking.sql:133). It has no TypeScript constant.
  ["30", "unique-click window"],
  // The step numbers on the timelines and the numbered lists.
  ["01", "first step"],
  ["02", "second step"],
  ["03", "third step"],
  ["04", "fourth step"],
  ["05", "fifth step"],
  ["06", "sixth step"],
])

/** Every number the page is allowed to show, as a set of normalised strings. */
function allowedNumbers(): Set<string> {
  const allowed = new Set<string>()

  const add = (value: number) => {
    allowed.add(String(value))
    allowed.add(value.toLocaleString("en-NG"))
  }

  // The constants, read as the pages read them.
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
  add(MAX_SALES)

  // The default scenario the calculator renders on the server.
  const split = computeSplit(DEFAULT_SCENARIO.priceNaira * 100, {
    platformFeeBps: PRICING_RULES.platformFeeBps,
    commissionBps: DEFAULT_SCENARIO.commissionPercent * 100,
    hasAffiliate: true,
  })
  add(split.platformFeeKobo / 100)
  add(split.affiliateCommissionKobo / 100)
  add(split.vendorNetKobo / 100)

  // The whole percentages the share bar prints beside each segment.
  for (const segment of stackedShareSegments([
    { label: "Your earnings", amountKobo: split.vendorNetKobo },
    { label: "Affiliate commission", amountKobo: split.affiliateCommissionKobo },
    { label: "Affilova fee", amountKobo: split.platformFeeKobo },
  ])) {
    add(segment.percent)
  }

  // The withdrawal block in the calculator, and the table on /pricing.
  for (const amountNaira of [MIN_WITHDRAWAL_NAIRA, 25_000, 100_000, 250_000]) {
    const result = computeWithdrawalFee(amountNaira * 100, PRICING_RULES.withdrawal)
    add(amountNaira)
    if (result.ok) {
      add(result.feeKobo / 100)
      add(result.netKobo / 100)
    }
  }

  // The year in the footer.
  add(new Date().getFullYear())

  // The footer prints the registered identity from lib/site-config.ts, so the
  // digits in it are the configuration's: a street number and a registration
  // number. Read from LEGAL rather than typed, so changing the address does not
  // need a second edit here.
  for (const value of numbersIn([LEGAL.registeredAddress, LEGAL.registrationNumber].join(" "))) {
    allowed.add(value)
  }

  for (const key of PROSE_NUMBERS.keys()) {
    allowed.add(key)
  }

  return allowed
}

function numbersIn(pageText: string): string[] {
  // "₦2,350", "10%", "7 days", "01" and "24" all become bare digits.
  return [...pageText.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((match) =>
    (match[0] ?? "").replace(/,/g, "").replace(/\.0+$/, ""),
  )
}

const PAGES = [
  { name: "/pricing", path: "/pricing", page: PricingPage, faq: PRICING_FAQ },
  { name: "/for-vendors", path: "/for-vendors", page: ForVendorsPage, faq: VENDOR_FAQ },
  { name: "/for-affiliates", path: "/for-affiliates", page: ForAffiliatesPage, faq: AFFILIATE_FAQ },
] as const

describe.each(PAGES)("$name", ({ page, path, faq }) => {
  const html = render(page)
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
    expect(html).toContain("<header")
    expect(html).toContain("<main")
    expect(html).toContain("<footer")
    expect(html).toContain("Skip to main content")
    // Two navigations carry it: the bar for wide screens and the panel behind
    // the menu button. One is visible at a time, and both point at this page.
    expect((html.match(/aria-current="page"/g) ?? []).length).toBeGreaterThan(0)
  })

  it("shows no number that is not a constant, a computed example or a step", () => {
    const allowed = allowedNumbers()
    const unexpected = numbersIn(pageText).filter((value) => !allowed.has(value))

    expect(unexpected, `numbers with no source: ${unexpected.join(", ")}`).toEqual([])
  })

  it("carries FAQ structured data that is the text on the page", () => {
    const match = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)

    expect(match).not.toBeNull()

    const parsed = JSON.parse(match?.[1] ?? "{}") as {
      "@type": string
      mainEntity: { name: string; acceptedAnswer: { text: string } }[]
    }

    expect(parsed["@type"]).toBe("FAQPage")
    expect(parsed.mainEntity).toHaveLength(faq.length)

    parsed.mainEntity.forEach((question, index) => {
      const source = faq[index] as FaqItem

      expect(question.name).toBe(source.question)
      expect(question.acceptedAnswer.text).toBe(source.answer)
      expect(pageText).toContain(source.question)
      expect(pageText).toContain(source.answer)
    })
  })

  it("is a static route: no request data in the page file", () => {
    const source = readPageSource(path)

    expect(source).not.toMatch(/\bcookies\(\)/)
    expect(source).not.toMatch(/\bheaders\(\)/)
    expect(source).not.toMatch(/export const dynamic\s*=/)
    expect(source).not.toMatch(/export const revalidate\s*=/)
  })
})

function readPageSource(path: string): string {
  return readFileSync(join(__dirname, "..", "app", path.slice(1), "page.tsx"), "utf8")
}

describe("the calculator is complete before any script runs", () => {
  const html = render(PricingPage)
  const pageText = text(html)

  it("renders the default scenario, with its numbers", () => {
    // The sentence the page shows with JavaScript off is the same one the live
    // region will read out later: the split of the default price and commission.
    expect(pageText).toContain(
      "For 1 sale: you receive ₦2,350, affiliates earn ₦2,150, Affilova's fee is ₦500.",
    )
  })

  it("renders the share bar with its legend and the table beside it", () => {
    expect(pageText).toContain("Your earnings")
    expect(pageText).toContain("Affiliate commission")
    expect(pageText).toContain("Affilova fee")
    expect(pageText).toContain("One sale")
    expect(pageText).toContain("₦4,900")
  })

  it("labels the example and links the earnings disclaimer", () => {
    expect(pageText).toContain("Example, not a forecast")
    expect(html).toContain('href="/earnings-disclaimer"')
  })
})

describe("the pages read the constants instead of copying them", () => {
  afterEach(() => {
    vi.doUnmock("../lib/site-config")
    vi.resetModules()
  })

  it("changes the fee on every page when PLATFORM_FEE_PERCENT changes", async () => {
    const before = text(render(PricingPage))
    const beforeVendors = text(render(ForVendorsPage))

    expect(before).toContain(`${PLATFORM_FEE_PERCENT}%`)

    vi.resetModules()
    vi.doMock("../lib/site-config", async (importOriginal) => {
      const actual = await importOriginal<typeof import("../lib/site-config")>()

      return { ...actual, PLATFORM_FEE_PERCENT: 17 }
    })

    const { default: PricingPageWithNewFee } = await import("../app/pricing/page")
    const { default: VendorsPageWithNewFee } = await import("../app/for-vendors/page")

    const after = text(render(PricingPageWithNewFee))
    const afterVendors = text(render(VendorsPageWithNewFee))

    expect(after).toContain("17%")
    expect(after).not.toContain(`${PLATFORM_FEE_PERCENT}%`)
    expect(afterVendors).toContain("17%")
    expect(beforeVendors).not.toContain("17%")
  })

  it("changes the withdrawal rules when the withdrawal constants change", async () => {
    const before = text(render(PricingPage))

    expect(before).toContain("₦5,000")

    vi.resetModules()
    vi.doMock("../lib/site-config", async (importOriginal) => {
      const actual = await importOriginal<typeof import("../lib/site-config")>()

      return { ...actual, MIN_WITHDRAWAL_NAIRA: 9_000 }
    })

    const { default: PricingPageWithNewMinimum } = await import("../app/pricing/page")
    const after = text(render(PricingPageWithNewMinimum))

    expect(after).toContain("₦9,000")
    expect(after).not.toContain("from ₦5,000 to withdraw")
  })
})
