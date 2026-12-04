import { describe, expect, it } from "vitest"

import { buildEvidenceSummary, buildEvidenceSubmission, formatKobo, type EvidenceFacts } from "./evidence-summary"

// The summary is the document a person sends to Paystack. These tests are as
// much about what is NOT in it as about what is.

const PAID = new Date("2026-11-09T13:05:00.000Z")
const DELIVERED = new Date("2026-11-09T13:05:02.000Z")
const OPENED = new Date("2026-11-20T08:30:00.000Z")
const DUE = new Date("2026-11-27T08:30:00.000Z")

function facts(overrides: Partial<EvidenceFacts> = {}): EvidenceFacts {
  return {
    orderNumber: "AFV-2026-0042",
    amountKobo: BigInt(1_250_000),
    currency: "NGN",
    paidAt: PAID,
    productTitle: "Excel for Small Business",
    productType: "Software",
    entitlementCreatedAt: DELIVERED,
    downloads: 3,
    firstDownloadAt: new Date("2026-11-09T13:06:00.000Z"),
    lastDownloadAt: new Date("2026-11-10T19:41:00.000Z"),
    refunds: 0,
    refundedKobo: BigInt(0),
    refundPolicyVersion: "2026-09",
    buyerEmail: "ada@example.com",
    disputeOpenedAt: OPENED,
    dueAt: DUE,
    ...overrides,
  }
}

describe("formatKobo", () => {
  it("writes naira with two decimals and thousands separators, never a float", () => {
    expect(formatKobo(BigInt(0))).toBe("₦0.00")
    expect(formatKobo(BigInt(5))).toBe("₦0.05")
    expect(formatKobo(BigInt(1_250_000))).toBe("₦12,500.00")
    expect(formatKobo(BigInt(1_000_000_000))).toBe("₦10,000,000.00")
    expect(formatKobo(BigInt(-1_250_000))).toBe("-₦12,500.00")
  })
})

describe("buildEvidenceSummary", () => {
  it("answers what, whether it was paid, whether it was delivered, and what happened since", () => {
    const summary = buildEvidenceSummary(facts())

    expect(summary).toContain("Order: AFV-2026-0042")
    expect(summary).toContain("Amount paid: ₦12,500.00 NGN")
    expect(summary).toContain("Paid: 9 November 2026, 14:05 (Lagos)")
    expect(summary).toContain("Product: Excel for Small Business")
    expect(summary).toContain("Product type: Software")
    expect(summary).toContain("Delivery: access created 9 November 2026, 14:05 (Lagos)")
    expect(summary).toContain("Downloads: 3, first at 9 November 2026, 14:06 (Lagos), last at 10 November 2026, 20:41 (Lagos)")
    expect(summary).toContain("Refunds on this order: none")
    expect(summary).toContain("Refund policy accepted: 2026-09")
    expect(summary).toContain("Dispute opened: 20 November 2026, 09:30 (Lagos)")
    expect(summary).toContain("Evidence due: 27 November 2026, 09:30 (Lagos)")
  })

  it("leaves the buyer's address out unless a person asks for it", () => {
    expect(buildEvidenceSummary(facts())).not.toContain("ada@example.com")
    expect(buildEvidenceSummary(facts(), { includeBuyerEmail: true })).toContain("Buyer email: ada@example.com")
  })

  it("never mentions an address, an IP, a device or a card", () => {
    const summary = buildEvidenceSummary(facts(), { includeBuyerEmail: true }).toLowerCase()

    for (const forbidden of ["ip address", "ip_hash", "device", "card number", "bin:", "last4", "street", "postcode", "user agent"]) {
      expect(summary).not.toContain(forbidden)
    }
  })

  it("says plainly when an order has no downloads at all", () => {
    const summary = buildEvidenceSummary(
      facts({ downloads: 0, firstDownloadAt: null, lastDownloadAt: null }),
    )

    expect(summary).toContain("Downloads: none recorded")
    expect(summary).not.toContain("first at not recorded")
  })

  it("counts a single download as one, with its time", () => {
    const summary = buildEvidenceSummary(
      facts({ downloads: 1, firstDownloadAt: PAID, lastDownloadAt: PAID }),
    )

    expect(summary).toContain("Downloads: 1, at 9 November 2026, 14:05 (Lagos)")
  })

  it("describes many downloads with the first and the last only", () => {
    const summary = buildEvidenceSummary(facts({ downloads: 240 }))

    expect(summary).toContain("Downloads: 240, first at")
    expect(summary).not.toContain("241")
  })

  it("describes a partial refund as what it is: refunds that happened", () => {
    const summary = buildEvidenceSummary(facts({ refunds: 1, refundedKobo: BigInt(500_000) }))

    expect(summary).toContain("Refunds on this order: 1, ₦5,000.00 in total")
  })

  it("keeps a long product title to one readable line", () => {
    const title =
      "The complete 2026 guide to bookkeeping for Nigerian small businesses, second edition, revised and expanded with a full year of worked examples and a glossary of terms"

    const summary = buildEvidenceSummary(facts({ productTitle: title }))
    const line = summary.split("\n").find((entry) => entry.startsWith("Product: "))

    expect(line).toBeDefined()
    expect(line?.length).toBeLessThanOrEqual("Product: ".length + 120)
    expect(line?.endsWith("...")).toBe(true)
  })

  it("says not recorded rather than guessing a missing fact", () => {
    const summary = buildEvidenceSummary(
      facts({
        paidAt: null,
        entitlementCreatedAt: null,
        productType: null,
        refundPolicyVersion: null,
        disputeOpenedAt: null,
        dueAt: null,
      }),
    )

    expect(summary).toContain("Paid: not recorded")
    expect(summary).toContain("Product type: not recorded")
    expect(summary).toContain("Refund policy accepted: not recorded")
    expect(summary).toContain("Evidence due: not recorded")
  })

  it("is plain text: no markup, no HTML entities", () => {
    const summary = buildEvidenceSummary(facts({ productTitle: "Sales <script> & fun" }))

    expect(summary).toContain("Sales <script> & fun")
    expect(summary).not.toContain("&lt;")
    expect(summary).not.toContain("<p>")
  })
})

describe("buildEvidenceSubmission", () => {
  it("sends the fields the endpoint asks for, with the summary as service details", () => {
    const submission = buildEvidenceSubmission(facts(), {
      customerPhone: " 08012345678 ",
      includeBuyerEmail: false,
      customerName: " Ada Okonkwo ",
    })

    expect(submission.customer_email).toBe("ada@example.com")
    expect(submission.customer_name).toBe("Ada Okonkwo")
    expect(submission.customer_phone).toBe("08012345678")
    expect(submission.service_details).toContain("Order: AFV-2026-0042")
    expect(submission.service_details).not.toContain("ada@example.com")
  })
})
