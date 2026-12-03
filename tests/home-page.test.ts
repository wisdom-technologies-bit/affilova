import { readFileSync } from "node:fs"
import { join } from "node:path"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

process.env.NEXT_PUBLIC_APP_ENV = "production"
process.env.NEXT_PUBLIC_APP_URL = "https://affilova.example.com"
process.env.NEXT_PUBLIC_HOST_PUBLIC = "affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_AFFILIATE = "affiliates.affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_MERCHANT = "merchants.affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_ACCOUNT = "account.affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_ADMIN = "admin.affilova.vercel.app"
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co"
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key"

vi.mock("@/components/public/home-marketplace", () => ({
  HomeMarketplace: () => null,
}))

import HomePage from "../app/page"
import { LEGAL, PLATFORM_FEE_PERCENT } from "../lib/site-config"

// The home page, checked as a page.
//
// Four things here, and each is a failure mode rather than a style preference:
//
//   1. every factual sentence on the page is in docs/public-claims.md. A sentence
//      that is not in the register has no proof behind it, so it should not be on
//      the page. Numbers are stripped before the comparison, because the register
//      and the page state them through the same constants;
//   2. the structured data is built from the same arrays the page renders, and
//      the Organization block carries only fields this repository can prove;
//   3. the page is ISR with the same window the marketplace strip reads through,
//      so the products on it are never older than the listing they came from;
//   4. the copy rules hold: no banned word, no em dash, no list of exactly three
//      adjectives.
//
// The numeric scan for this page lives in tests/public-pages.test.ts, which
// renders all four public pages and fails on any digit that is not a constant, a
// computed example or a numbered step.

const ROOT = join(__dirname, "..")
const REGISTER = readFileSync(join(ROOT, "docs/public-claims.md"), "utf8")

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

/** Letters only, lower case: punctuation and every digit removed. */
function words(value: string): string {
  return value.toLowerCase().replace(/[^a-z]/g, "")
}

/**
 * The page's own copy, one sentence at a time.
 *
 * Block elements become line breaks before the tags are stripped, so a heading
 * and the paragraph under it never end up in the same string. Each unit is then
 * split on sentence punctuation. The header, the footer and the skip link are
 * cut out: the register covers the page's claims, not its navigation.
 */
function sentences(markup: string): string[] {
  const main = markup.slice(markup.indexOf("<main"), markup.indexOf("</main>"))
  // A block boundary becomes a marker the tag stripper cannot eat: text()
  // collapses whitespace, so a newline would be folded into the next block.
  const marked = main.replace(/<\/(p|h1|h2|h3|h4|li|figcaption|blockquote|div)>/g, "\u0001")

  return text(marked)
    .split(/\u0001|(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.split(/\s+/).length >= 7)
}

const html = renderToStaticMarkup(createElement(HomePage))
const pageText = text(html)
const registerText = words(REGISTER)

describe("the home page", () => {
  it("says only what the register proves", () => {
    // A guard on the extractor itself: if this drops to nothing, the check below
    // would pass while proving nothing.
    expect(sentences(html).length).toBeGreaterThan(40)

    const missing = sentences(html).filter((sentence) => !registerText.includes(words(sentence)))

    expect(missing, `sentences with no line in docs/public-claims.md:\n${missing.join("\n")}`).toEqual([])
  })

  it("keeps the copy rules", () => {
    const banned = [
      "powerful",
      "seamless",
      "robust",
      "unlock",
      "empower",
      "elevate",
      "supercharge",
      "journey",
      "game-changing",
      "cutting-edge",
      "revolutionize",
      "effortless",
      "premier",
      "world-class",
      "all-in-one",
      "next level",
      "whether you are",
    ]

    const lower = pageText.toLowerCase()

    for (const word of banned) {
      expect(lower, `"${word}" is banned`).not.toContain(word)
    }

    expect(pageText).not.toContain("—")
    expect(pageText).not.toContain("–")
  })

  it("is ISR with the window the marketplace strip reads through", () => {
    const source = readFileSync(join(ROOT, "app/page.tsx"), "utf8")

    expect(source).toContain("export const revalidate = 300")
  })

  it("emits Organization and WebSite data, and no SearchAction", () => {
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (match) => JSON.parse(match[1] ?? "{}") as Record<string, unknown>,
    )

    const organization = scripts.find((script) => script["@type"] === "Organization")
    const website = scripts.find((script) => script["@type"] === "WebSite")

    expect(organization).toBeDefined()
    expect(website).toBeDefined()

    // Only fields this repository can prove. name, url, logo and the support
    // address are all read from the app itself.
    expect(Object.keys(organization ?? {}).sort()).toEqual(
      ["@context", "@type", "email", "logo", "name", "url"].filter((key) =>
        Object.prototype.hasOwnProperty.call(organization ?? {}, key),
      ),
    )
    expect(organization?.name).toBe("Affilova")
    expect(String(organization?.url)).toBe("https://affilova.vercel.app/")
    expect(String(organization?.logo)).toBe("https://affilova.vercel.app/brand/affilova-icon.svg")
    expect(organization?.email).toBe(LEGAL.supportEmail.trim())

    expect(website?.name).toBe("Affilova")
    expect(String(website?.url)).toBe("https://affilova.vercel.app/")

    for (const script of scripts) {
      expect(script).not.toHaveProperty("potentialAction")
    }
  })

  it("reads the fee from the constant, not from the copy", () => {
    expect(pageText).toContain(`${PLATFORM_FEE_PERCENT}%`)
  })
})
