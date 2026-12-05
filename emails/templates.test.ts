import { toPlainText } from "@react-email/render"
import { createElement } from "react"
import { describe, expect, it } from "vitest"

import { emailTemplateCatalog, type EmailTemplateEntry } from "@/emails/catalog"
import { PLAIN_TEXT_OPTIONS, renderEmail } from "@/emails/render"
import {
  PurchaseReceipt,
  purchaseReceiptSample,
  purchaseReceiptSubject,
} from "@/emails/templates/purchase-receipt"
import { contrastRatio } from "@/lib/design/contrast"
import {
  EMAIL_COLOURS,
  EMAIL_CONTRAST_PAIRS,
  EMAIL_DARK_COLOURS,
  EMAIL_DARK_TINTS,
  EMAIL_MAX_WIDTH,
  EMAIL_TINTS,
} from "@/lib/design/tokens"
import { SUBJECT_TITLE_MAX } from "@/emails/types"
import { checkCopy, preheaderFromHtml, visibleTextFromHtml } from "@/lib/email/copy-gate"

// Every template, checked against the rules that make an email work in a client
// we do not control.
//
// These are properties, not appearances: a mail client strips the stylesheet, so
// the only style that survives is inline; a client with images off shows the alt
// text; a client that blocks a button's background still has to leave a way
// through, so the link is printed under it; a link that is not absolute https is a
// broken link in every client that proxies it. Each one is asserted for every
// template in the catalogue, so a new template is covered by adding it to the
// catalogue.
//
// What is not asserted here: that an email looks right. That is the style guide
// and the review screenshots, in docs/design-review/emails-2.

const entries = emailTemplateCatalog()

function each(name: string, run: (entry: EmailTemplateEntry) => void | Promise<void>): void {
  for (const entry of entries) {
    it(`${name}: ${entry.name}`, async () => {
      await run(entry)
    })
  }
}

/** Every anchor's href, decoded, in document order. */
function hrefs(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((match) => match[1].replace(/&amp;/g, "&"))
}

/** Links that wrap an image: the wordmark in the band. */
function imageLinkHrefs(html: string): Set<string> {
  return new Set(
    [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>\s*<img/g)].map((match) =>
      match[1].replace(/&amp;/g, "&"),
    ),
  )
}

/** Every img element, as a string. */
function images(html: string): string[] {
  return [...html.matchAll(/<img\b[^>]*>/g)].map((match) => match[0])
}

/** Every src in the markup, decoded. */
function srcs(html: string): string[] {
  return [...html.matchAll(/<img[^>]*src="([^"]*)"/g)].map((match) => match[1].replace(/&amp;/g, "&"))
}

/** Every value of a style attribute, in document order. */
function styleAttributes(html: string): string[] {
  return [...html.matchAll(/style="([^"]*)"/g)].map((match) => match[1])
}

/** The background of the button cell: the one `bgcolor` in the document. */
function buttonBackground(html: string): string | null {
  const match = /<td[^>]*bgcolor="(#[0-9A-Fa-f]{6})"/.exec(html)

  return match === null ? null : match[1]
}

/** Every colour the palette allows, light and dark, including the tints. */
const PALETTE = new Set(
  [
    ...Object.values(EMAIL_COLOURS),
    ...Object.values(EMAIL_DARK_COLOURS),
    ...Object.values(EMAIL_TINTS).flatMap((tint) => [tint.surface, tint.ink]),
    ...Object.values(EMAIL_DARK_TINTS).flatMap((tint) => [tint.surface, tint.ink]),
  ].map((value) => value.toUpperCase()),
)

describe("email templates: structure", () => {
  each("has exactly one h1", (entry) => {
    expect(entry.html.match(/<h1[\s>]/g) ?? []).toHaveLength(1)
  })

  each("declares its language and direction", (entry) => {
    expect(entry.html).toMatch(/<html[^>]*lang="en"/)
    expect(entry.html).toMatch(/<html[^>]*dir="ltr"/)
  })

  each("carries a preview text, hidden from the body", (entry) => {
    // The preheader is the line a client shows next to the subject. It has to be
    // there, it has to have words in it, and it has to be out of the body: a
    // client that showed it twice would read as a mistake.
    const preview = /<div style="display:none[^"]*"[^>]*>([^<]+)</.exec(entry.html)

    expect(preview, `${entry.name} has no preview text`).not.toBeNull()
    expect((preview?.[1] ?? "").trim().length).toBeGreaterThan(10)
    expect(preheaderFromHtml(entry.html)).toBe((preview?.[1] ?? "").trim())
  })

  each("is designed for 600px and never wider", (entry) => {
    expect(entry.html).toContain(`max-width:${EMAIL_MAX_WIDTH}px`)

    for (const width of entry.html.match(/width:\s*(\d{3,4})px/g) ?? []) {
      expect(Number(width.replace(/\D/g, ""))).toBeLessThanOrEqual(EMAIL_MAX_WIDTH)
    }
  })

  each("is built from layout tables, and says so", (entry) => {
    const tables = entry.html.match(/<table\b[^>]*>/g) ?? []

    expect(tables.length).toBeGreaterThan(3)

    for (const table of tables) {
      expect(table, `${entry.name}: a table without role=presentation`).toContain('role="presentation"')
    }
  })

  each("has one primary button, and prints its link underneath", (entry) => {
    // The Outlook-only VML copy of the button is how a button is made bulletproof:
    // Outlook does not draw a CSS background on an anchor.
    const vml = entry.html.match(/<v:roundrect\b/g) ?? []
    const fallback = entry.html.includes(
      "If the button does not work, copy this link into your browser:",
    )

    expect(vml.length).toBeLessThanOrEqual(1)
    expect(fallback).toBe(vml.length === 1)

    if (vml.length === 1) {
      // 46px in the VML, 44px or more in the anchor's line height.
      expect(entry.html).toMatch(/v:roundrect[^>]*height:46px/)
      expect(entry.html).toMatch(/line-height:4[4-9]px/)
    }
  })
})

describe("email templates: links", () => {
  each("every link is absolute https", (entry) => {
    for (const href of hrefs(entry.html)) {
      // The four Supabase Auth templates are rendered with Supabase's own
      // variables and are not sent by this app, so their links begin with
      // {{ .SiteURL }} and become absolute at send time.
      const rest = href.replace(/^\{\{\s*\.SiteURL\s*\}\}/, "")

      if (rest !== href) {
        expect(rest.startsWith("/"), `${entry.name}: ${href}`).toBe(true)

        continue
      }

      expect(href.startsWith("https://"), `${entry.name}: ${href}`).toBe(true)
    }
  })

  each("has no http, javascript:, data: or mailto: link", (entry) => {
    expect(entry.html).not.toMatch(/href="http:/i)
    expect(entry.html.toLowerCase()).not.toContain("javascript:")
    expect(entry.html).not.toMatch(/href="data:/i)
    expect(entry.html).not.toMatch(/href="mailto:/i)
  })

  each("links only to pages this product has", (entry) => {
    // The footer's quiet row: the four public pages that exist. A link to a page
    // that is not built is worse than no link, because it is a 404 in a receipt.
    const allowed = ["/", "/contact", "/terms-of-service", "/privacy-policy", "/refund-policy"]
    const footerLinks = hrefs(entry.html).filter((href) => href.includes("affilova.example") || href.includes("{{ .SiteURL }}"))

    expect(footerLinks.length).toBeGreaterThan(2)

    for (const href of footerLinks) {
      const path = href.replace(/^https:\/\/[^/]+/, "").replace(/^\{\{\s*\.SiteURL\s*\}\}/, "")

      if (path.startsWith("/access/") || path.startsWith("/auth/confirm") || path.includes("/vat/") || path.includes("/transactions")) {
        continue
      }

      expect(allowed, `${entry.name}: ${href}`).toContain(path === "" ? "/" : path)
    }
  })
})

describe("email templates: images", () => {
  each("every image is absolute https with alt, width, height and display:block", (entry) => {
    const all = images(entry.html)

    expect(all.length).toBeGreaterThan(0)

    for (const image of all) {
      expect(image).toMatch(/src="(https:\/\/|\{\{ \.SiteURL \}\}\/)/)
      expect(image).toMatch(/alt="[^"]+"/)
      expect(image).toMatch(/width="\d+"/)
      expect(image).toMatch(/height="\d+"/)
      expect(image).toMatch(/display:block/)
    }

    for (const src of srcs(entry.html)) {
      expect(src.startsWith("https://") || src.startsWith("{{ .SiteURL }}/")).toBe(true)
    }
  })

  each("renders no image at all when a product has no cover", (entry) => {
    // One image is the wordmark in the band. A product row with no cover adds
    // none: no placeholder, no empty box, no broken image.
    expect(images(entry.html).length).toBe(1)
  })
})

describe("email templates: text version", () => {
  each("contains every link the HTML contains", (entry) => {
    const imageLinks = imageLinkHrefs(entry.html)

    for (const link of new Set(hrefs(entry.html))) {
      if (imageLinks.has(link)) {
        continue
      }

      expect(entry.text, `${entry.name} is missing ${link}`).toContain(link)
    }
  })

  each("carries the key facts and no markup", (entry) => {
    expect(entry.text.length).toBeGreaterThan(80)
    expect(entry.text).not.toContain("<")
    expect(entry.text).not.toContain("&nbsp;")
    expect(entry.text).not.toContain("&#x27;")
    expect(entry.text).not.toMatch(/\u200b/)

    for (const amount of new Set(entry.html.match(/₦[\d,]+/g) ?? [])) {
      expect(entry.text).toContain(amount)
    }
  })

  each("is the render package's own converter, not a second text format", (entry) => {
    expect(toPlainText(entry.html, PLAIN_TEXT_OPTIONS)).toBe(entry.text)
    expect(entry.text).not.toContain("<p")
    expect(entry.text).not.toContain("style=")
  })
})

describe("email templates: weight and independence", () => {
  each("is under 94 KB, so Gmail does not clip it", (entry) => {
    expect(Buffer.byteLength(entry.html, "utf8")).toBeLessThan(94 * 1024)
  })

  each("has no external stylesheet, no external font and no script", (entry) => {
    expect(entry.html).not.toMatch(/<link[^>]+rel="stylesheet"/i)
    expect(entry.html).not.toMatch(/@import/i)
    expect(entry.html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|use\.typekit/i)
    expect(entry.html).not.toMatch(/@font-face/i)
    expect(entry.html).not.toMatch(/<script/i)
    // No tracking pixel: a 1x1 image is a 1x1 image whatever it is called.
    expect(entry.html).not.toMatch(/width="1"[^>]*height="1"/i)
    expect(entry.html).not.toMatch(/height="1"[^>]*width="1"/i)
  })

  each("uses only colours from lib/design/tokens.ts", (entry) => {
    const hexes = [...new Set((entry.html.match(/(?<![&\w])#[0-9A-Fa-f]{3,8}\b/g) ?? []))].map((hex) =>
      hex.toUpperCase(),
    )

    for (const hex of hexes) {
      expect(PALETTE.has(hex), `${entry.name} uses ${hex}, which is not a token`).toBe(true)
    }
  })

  each("asks for a system font stack and downloads nothing", (entry) => {
    expect(entry.html).toContain("-apple-system")
    expect(entry.html).not.toContain("https://fonts.")
    // The headline face is a serif every install already has.
    expect(entry.html).toContain("Georgia")
  })
})

describe("email templates: what an old client cannot do", () => {
  each("uses no flex, no grid, no position and no background image", (entry) => {
    for (const style of styleAttributes(entry.html)) {
      expect(style, `${entry.name}: ${style}`).not.toMatch(/display:\s*flex/i)
      expect(style, `${entry.name}: ${style}`).not.toMatch(/display:\s*grid/i)
      expect(style, `${entry.name}: ${style}`).not.toMatch(/(^|;)\s*position:/i)
      expect(style, `${entry.name}: ${style}`).not.toMatch(/background-image/i)
    }
  })

  each("carries the dark-mode and phone rules, from the tokens", (entry) => {
    expect(entry.html).toContain("@media (prefers-color-scheme: dark)")
    expect(entry.html).toContain("@media (max-width: 480px)")
    expect(entry.html).toContain('content="light dark"')
    expect(entry.html).toContain("color-scheme: light dark")
    // The dark page is a warm near-black, not an inversion to white-on-white.
    expect(entry.html).toContain(EMAIL_DARK_COLOURS.page)
    expect(entry.html).toContain(EMAIL_DARK_COLOURS.card)
  })

  each("keeps its text readable when a client inverts the colours", (entry) => {
    // Gmail's apps invert on their own. The one thing that must never happen is
    // white text on a white surface, or pure black on a pure black one.
    const inks = [EMAIL_COLOURS.ink, EMAIL_DARK_COLOURS.ink, EMAIL_COLOURS.body, EMAIL_DARK_COLOURS.body]

    for (const ink of inks) {
      expect(ink.toUpperCase()).not.toBe("#FFFFFF")
      expect(ink.toUpperCase()).not.toBe("#000000")
    }
  })
})

describe("email templates: contrast", () => {
  it("every pair in the palette is at 4.5:1, light and dark", () => {
    for (const pair of EMAIL_CONTRAST_PAIRS) {
      expect(
        contrastRatio(pair.foreground, pair.background),
        `${pair.name}: ${pair.foreground} on ${pair.background}`,
      ).toBeGreaterThanOrEqual(pair.minimum)
    }
  })

  it("the pairs cover every text colour the templates use", () => {
    const measured = new Set(EMAIL_CONTRAST_PAIRS.flatMap((pair) => [pair.foreground, pair.background]))

    for (const colour of [EMAIL_COLOURS.ink, EMAIL_COLOURS.body, EMAIL_COLOURS.muted, EMAIL_COLOURS.accentInk, EMAIL_COLOURS.brand]) {
      expect(measured.has(colour), `${colour} is used but never measured`).toBe(true)
    }
  })

  each("the button really is brand-600 with a white label", (entry) => {
    if (!entry.html.includes("v:roundrect")) {
      return
    }

    expect(buttonBackground(entry.html)).toBe(EMAIL_COLOURS.brand.toUpperCase())
    expect(entry.html).toContain(`color:${EMAIL_COLOURS.onBrand.toUpperCase()}`)
    expect(contrastRatio(EMAIL_COLOURS.onBrand, EMAIL_COLOURS.brand)).toBeGreaterThanOrEqual(4.5)
  })
})

describe("email templates: the copy gate", () => {
  each("reads like a person: no shouting, no filler, no em dash", (entry) => {
    const issues = checkCopy({
      subject: entry.subject,
      preheader: entry.preheader,
      visibleText: visibleTextFromHtml(entry.html),
      plainText: entry.text,
    })

    expect(issues, `${entry.name}: ${JSON.stringify(issues, null, 2)}`).toHaveLength(0)
  })

  each("has a subject a phone shows in full", (entry) => {
    expect(entry.subject.length).toBeLessThanOrEqual(60)
    expect(entry.subject).not.toContain("\n")
    expect(entry.subject).not.toContain("!")
  })
})

describe("email templates: user-supplied text is escaped", () => {
  const HOSTILE = {
    script: '<script>alert("x")</script>',
    quotes: `He said "buy" and 'sold' it`,
    ampersand: "R&D <b>bold</b> & more",
    long: "A".repeat(300),
    unbroken: "B".repeat(300),
  }

  function receiptWith(productTitle: string): { html: string; text: string; subject: string } {
    const props = { ...purchaseReceiptSample, productTitle }
    const rendered = renderEmail(createElement(PurchaseReceipt, props))

    return { ...rendered, subject: purchaseReceiptSubject(props) }
  }

  it("turns a script tag into text, never into a tag", () => {
    const { html, text } = receiptWith(HOSTILE.script)

    expect(html).not.toContain("<script")
    expect(html).toContain("&lt;script&gt;")
    expect(text).toContain("script")
  })

  it("escapes quotes and ampersands", () => {
    const { html } = receiptWith(HOSTILE.quotes)

    expect(html).not.toContain(`said "buy"`)
    expect(html).toContain("&quot;buy&quot;")
    expect(html).toContain("&#x27;sold&#x27;")

    const withAmpersand = receiptWith(HOSTILE.ampersand)

    expect(withAmpersand.html).toContain("R&amp;D")
    expect(withAmpersand.html).not.toContain("<b>bold</b>")
  })

  it("keeps a 300 character title inside the message, and cuts it in the subject", () => {
    const { html, subject } = receiptWith(HOSTILE.long)

    expect(Buffer.byteLength(html, "utf8")).toBeLessThan(94 * 1024)
    expect(html).toContain("A".repeat(100))
    expect(html).toContain("word-break")
    expect(subject.length).toBeLessThanOrEqual(60)
    expect(subject.endsWith("…")).toBe(true)
    // The title itself is capped at 80 before the whole line is capped at 60, so
    // a long title is cut twice: once as a title, once as a subject.
    expect(subject.replace("Your download is ready: ", "").length).toBeLessThanOrEqual(SUBJECT_TITLE_MAX)
  })

  it("wraps a 300 character string with no spaces instead of overflowing", () => {
    const { html, subject } = receiptWith(HOSTILE.unbroken)

    expect(html).toContain("B".repeat(100))
    expect(html).toMatch(/word-break:break-(word|all)/)
    expect(subject.length).toBeLessThanOrEqual(60)
  })

  it("flattens a newline in a title so the subject stays one line", () => {
    expect(receiptWith("Two\nlines\r\nhere").subject).toBe("Your download is ready: Two lines here")
  })

  it("leaves a short title alone", () => {
    expect(receiptWith("Small book").subject).toBe("Your download is ready: Small book")
  })
})

describe("email templates: text snapshots", () => {
  it("matches the committed text versions", () => {
    const snapshot = Object.fromEntries(entries.map((entry) => [entry.name, entry.text]))

    expect(snapshot).toMatchSnapshot()
  })
})
