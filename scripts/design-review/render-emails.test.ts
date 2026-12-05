import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { EmailPreviews } from "@/components/design-guide/email-previews"
import { emailTemplateCatalog } from "@/emails/catalog"

// The email review pages.
//
// Renders the Emails section of the style guide through the real component, then
// writes one standalone page per template per variant, taken from the very iframe
// the guide shows: the srcdoc attribute of each frame is what a browser renders
// inside it, so the page that is screenshotted cannot differ from the frame an
// admin sees.
//
// Four variants per template: 600 and 360 wide, each in light and in dark. The
// dark pair is the guide's own dark frames, which are the message with its
// prefers-color-scheme block lifted to the top level (emails/dark-mode.ts). No
// second stylesheet exists anywhere in this pipeline.
//
// Two adjustments, both of them to the review page only and never to a template:
//
//   * the wordmark's absolute URL becomes a local file, because a review machine
//     cannot resolve affilova.example and a broken image would hide a layout
//     problem behind a broken image;
//   * nothing else is touched. The styles are the template's own inline styles,
//     and the page loads no stylesheet at all.
//
// The screenshots themselves are taken in Chrome by
// scripts/design-review/capture-emails.mjs; see
// docs/design-review/emails-2/README.md for the command.

const OUTPUT = join(process.cwd(), "docs/design-review/emails-2/html")
const LOGO = join(process.cwd(), "public/brand/email/affilova-logo-email-white.png")

/** The variants the guide shows, and the order it shows them in. */
export const EMAIL_VARIANTS = [
  { width: 600, mode: "light" },
  { width: 600, mode: "dark" },
  { width: 360, mode: "light" },
  { width: 360, mode: "dark" },
] as const

const env: Readonly<Record<string, string>> = {
  NEXT_PUBLIC_APP_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://affilova.example.com",
  NEXT_PUBLIC_HOST_PUBLIC: "affilova.example.com",
  NEXT_PUBLIC_HOST_AFFILIATE: "affiliates.affilova.example.com",
  NEXT_PUBLIC_HOST_MERCHANT: "merchants.affilova.example.com",
  NEXT_PUBLIC_HOST_ACCOUNT: "account.affilova.example.com",
  NEXT_PUBLIC_HOST_ADMIN: "admin.affilova.example.com",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
}

for (const [key, value] of Object.entries(env)) {
  process.env[key] = value
}

/** The five entities React writes into an attribute. */
function decodeAttribute(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
}

interface Frame {
  title: string
  html: string
}

/**
 * Every iframe in the rendered guide: its title, and its srcdoc decoded.
 *
 * A srcdoc attribute is HTML, so it is read to the matching quote rather than to
 * the next one: an email is full of quotes, and every one of them is escaped.
 */
function frames(html: string): Frame[] {
  const pattern = /<iframe\b[^>]*\btitle="([^"]*)"[^>]*\bsrcdoc="((?:[^"]|&quot;)*)"/gi

  return [...html.matchAll(pattern)].map((match) => ({
    title: decodeAttribute(match[1] ?? ""),
    html: decodeAttribute(match[2] ?? ""),
  }))
}

function localLogo(html: string): string {
  // Both shapes: an absolute site URL, and the Supabase templates' own
  // {{ .SiteURL }} variable, which is not a URL a browser can fetch.
  return html
    .replace(/https?:\/\/[^"]*\/brand\/email\/affilova-logo-email-white\.png/g, "logo.png")
    .replace(/\{\{\s*\.SiteURL\s*\}\}\/brand\/email\/affilova-logo-email-white\.png/g, "logo.png")
}

describe.skipIf(process.env.SCREENS !== "1")("the email review pages", () => {
  it("writes one page per template per variant, taken from the style guide's frames", () => {
    const entries = emailTemplateCatalog()
    const section = renderToStaticMarkup(createElement(EmailPreviews, { entries }))

    mkdirSync(OUTPUT, { recursive: true })
    writeFileSync(join(OUTPUT, "logo.png"), readFileSync(LOGO))

    const all = frames(section)

    expect(all).toHaveLength(entries.length * EMAIL_VARIANTS.length)

    let written = 0

    entries.forEach((entry) => {
      for (const variant of EMAIL_VARIANTS) {
        const title = `${entry.title} at ${variant.width}px, ${variant.mode}`
        const frame = all.find((candidate) => candidate.title === title)

        expect(frame, `${entry.name} has no ${variant.width} ${variant.mode} frame`).toBeDefined()
        expect(frame?.html).toContain("<html")

        const page = localLogo(frame?.html ?? "").replace(
          "<head>",
          `<head>\n<meta name="review-width" content="${variant.width}">\n<meta name="review-mode" content="${variant.mode}">`,
        )

        writeFileSync(join(OUTPUT, `${entry.name}-${variant.width}-${variant.mode}.html`), `${page}\n`)
        written += 1
      }
    })

    const onDisk = readdirSync(OUTPUT).filter((name) => name.endsWith(".html"))

    expect(onDisk).toHaveLength(written)
  })
})
