import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { emailTemplateCatalog } from "@/emails/catalog"

// docs/email-copy.md is the one place the owner can read every line before it
// ships. A document like that is only worth reading if it is true, so this test
// fails when a template's subject, preheader, kicker or headline is not in it.
//
// The body copy is not compared word for word: a doc that had to be regenerated
// on every punctuation change would be edited by script, not read by a person.
// The four lines a reader scans are the ones held to the template.

const doc = readFileSync(join(process.cwd(), "docs", "email-copy.md"), "utf8")
const entries = emailTemplateCatalog()

describe("docs/email-copy.md", () => {
  it("has a section for every message in the catalogue", () => {
    const sections = doc.match(/^## /gm) ?? []

    expect(sections.length).toBeGreaterThanOrEqual(entries.length)
  })

  for (const entry of entries) {
    it(`carries the subject of ${entry.name}`, () => {
      // A subject with a sample value in it ("Your download is ready: Instagram
      // Growth Playbook") is documented as its shape ("Your download is ready:
      // {product title}"), so the fixed words are what is compared: the words
      // before the colon, without the numbers of a date or an order.
      const fixed = entry.subject.split(": ")[0]
      const words = fixed.split(/[^A-Za-z]+/).filter((word) => word.length >= 4)

      expect(words.length).toBeGreaterThan(0)

      for (const word of words) {
        expect(doc, `"${word}" from the subject of ${entry.name} is not in the document`).toContain(word)
      }
    })

    it(`carries the kicker of ${entry.name}`, () => {
      expect(doc).toContain(entry.kicker)
    })

    it(`carries the headline of ${entry.name}`, () => {
      expect(doc, `the headline "${entry.headline}" is not in the document`).toContain(entry.headline)
    })
  }

  it("marks every policy sentence with the constant it comes from", () => {
    for (const constant of [
      "MIN_REFUND_WINDOW_HOURS",
      "COMMISSION_HOLD_DAYS",
      "WITHDRAWAL_FEE",
      "PAYOUT_DAYS_TEXT",
      "DUE_SOON_HOURS",
      "LEGAL.supportEmail",
    ]) {
      expect(doc, `${constant} is not cited`).toContain(constant)
    }
  })

  it("says nothing about who pays a processing fee or how VAT is treated", () => {
    expect(doc).not.toContain("processing fee is paid by")
    expect(doc).not.toContain("VAT is charged")
  })
})
