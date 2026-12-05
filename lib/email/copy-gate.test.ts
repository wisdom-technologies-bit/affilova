import { describe, expect, it } from "vitest"

import {
  ALL_CAPS_ALLOWLIST,
  BANNED_PHRASES,
  PREHEADER_LIMIT,
  SUBJECT_LIMIT,
  bannedPhrasesIn,
  checkCopy,
  preheaderFromHtml,
  shoutingWords,
  visibleTextFromHtml,
} from "./copy-gate"
import { LEGAL } from "@/lib/site-config"

// The copy gate, on its own.
//
// These are the rules the owner asked for, written as tests so a template cannot
// drift back into the voice it had before. The gate is also run over every
// rendered template in emails/templates.test.ts; this file tests the function
// itself, including the sentences it is supposed to refuse.

const CLEAN = {
  subject: "Your download is ready: Small book",
  preheader: "Order AFV-2026-000142 is paid. The link opens your files.",
  visibleText: "Your download is ready. The link works while the order stands.",
  plainText: "Your download is ready.\n\nhttps://affilova.example/access/token",
}

describe("checkCopy", () => {
  it("passes a plain message", () => {
    expect(checkCopy(CLEAN)).toEqual([])
  })

  it("refuses a subject longer than a phone shows", () => {
    const issues = checkCopy({ ...CLEAN, subject: "A".repeat(SUBJECT_LIMIT + 1) })

    expect(issues.map((issue) => issue.rule)).toContain(`subject over ${SUBJECT_LIMIT} characters`)
  })

  it("refuses an empty subject or preheader", () => {
    expect(checkCopy({ ...CLEAN, subject: "  " }).map((issue) => issue.rule)).toContain("subject is empty")
    expect(checkCopy({ ...CLEAN, preheader: "" }).map((issue) => issue.rule)).toContain("preheader is empty")
  })

  it("refuses a preheader longer than a client shows beside the subject", () => {
    const issues = checkCopy({ ...CLEAN, preheader: "B".repeat(PREHEADER_LIMIT + 1) })

    expect(issues.map((issue) => issue.rule)).toContain(`preheader over ${PREHEADER_LIMIT} characters`)
  })

  it("refuses an exclamation mark in a subject", () => {
    expect(checkCopy({ ...CLEAN, subject: "Your file is ready!" }).map((issue) => issue.rule)).toContain(
      "exclamation mark in subject",
    )
  })

  it("refuses an em dash anywhere", () => {
    const issues = checkCopy({ ...CLEAN, visibleText: "Your file is ready \u2014 open it." })

    expect(issues.map((issue) => issue.rule)).toContain("em dash in visible text")
  })

  it("refuses an emoji anywhere", () => {
    const issues = checkCopy({ ...CLEAN, preheader: "Your file is ready \u{1F389}" })

    expect(issues.map((issue) => issue.rule)).toContain("emoji in preheader")
  })

  it("refuses a word in capitals, and allows the acronyms and the registered name", () => {
    expect(checkCopy({ ...CLEAN, visibleText: "THIS IS IMPORTANT" }).map((issue) => issue.rule)).toContain(
      'all-caps word "THIS" in visible text',
    )

    const allowed = `${ALL_CAPS_ALLOWLIST.join(" ")} ${LEGAL.entityName}`

    expect(checkCopy({ ...CLEAN, visibleText: `VAT and NGN on order AFV-2026-000142. ${allowed}` })).toEqual([])
  })

  it("refuses every phrase on the list", () => {
    for (const phrase of BANNED_PHRASES) {
      const issues = checkCopy({ ...CLEAN, visibleText: `Some words ${phrase} more words` })

      expect(
        issues.some((issue) => issue.rule.includes(phrase)),
        `${phrase} was not caught`,
      ).toBe(true)
    }
  })

  it("matches a phrase whatever its case", () => {
    expect(bannedPhrasesIn("We Are Thrilled to tell you")).toContain("we are thrilled")
  })

  it("reports every problem, not just the first", () => {
    const issues = checkCopy({
      subject: "Great news!",
      preheader: "Dive in \u2014 it is ready",
      visibleText: "UNLEASH the journey",
      plainText: "kindly do not hesitate",
    })

    expect(issues.length).toBeGreaterThan(4)
  })
})

describe("shoutingWords", () => {
  it("finds capitalised words and ignores single letters", () => {
    expect(shoutingWords("OK I am READY")).toEqual(["OK", "READY"])
  })

  it("does not treat an order number as shouting", () => {
    expect(shoutingWords("Order AFV-2026-000142")).toEqual([])
  })
})

describe("reading a rendered message back", () => {
  it("reads the preheader out of the hidden div", () => {
    const html =
      '<body><div style="display:none;overflow:hidden" data-skip-in-text="true">The line beside the subject</div><p>Body</p></body>'

    expect(preheaderFromHtml(html)).toBe("The line beside the subject")
  })

  it("reads the visible words, without the head, the styles or the comments", () => {
    const html = [
      "<html><head><style>.a{color:red}</style></head>",
      '<body><div style="display:none" data-skip-in-text="true">Hidden line</div>',
      "<!--[if mso]><p>Outlook only</p><![endif]-->",
      "<h1>Your download is ready</h1><p>Order&nbsp;AFV&#x27;s &amp; more</p></body></html>",
    ].join("")

    const text = visibleTextFromHtml(html)

    expect(text).toBe("Your download is ready Order AFV's & more")
    expect(text).not.toContain("Hidden line")
    expect(text).not.toContain("Outlook only")
    expect(text).not.toContain("color:red")
  })
})
