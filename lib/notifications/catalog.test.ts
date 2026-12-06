import { describe, expect, it } from "vitest"

import {
  BODY_LIMIT,
  MANDATORY_KINDS,
  NOTIFICATION_CATALOG,
  NOTIFICATION_KINDS,
  TITLE_LIMIT,
  buildNotification,
  canDisableKind,
  copyIssuesFor,
  isNotificationKind,
  kindsForRoles,
  mandatoryReasonFor,
  pathFor,
} from "./catalog"

// The catalogue is the single source of truth, so these tests are the contract
// every producer and every screen inherits:
//
//   * every kind has an audience, a title, a body, an icon, a tint, a target and
//     a group, or the screen would have a row it cannot draw;
//   * every builder runs on a full payload and passes the copy gate, so no
//     notification can ship with a dash where a product name should be;
//   * money and security kinds cannot be switched off, and nothing else is
//     locked;
//   * no target is absolute, so no notification can send a person off the host.

// Fixture values are deliberately gate-safe (no all-caps tokens): the copy gate
// judges the shape of a sentence, and a real product title or reference is data,
// not copy. What this table proves is that every builder produces a sentence a
// person could read, with no em dash, no emoji and no shouting.
const FULL_PAYLOADS = {
  "vendor.sale": { orderNumber: "afv-1001", productTitle: "canva templates", amountKobo: 450000 },
  "vendor.product_approved": { productId: "p-1", productTitle: "canva templates" },
  "vendor.product_rejected": {
    productId: "p-1",
    productTitle: "canva templates",
    reason: "The file did not match the description.",
  },
  "vendor.refund_requested": {
    orderNumber: "afv-1001",
    productTitle: "canva templates",
    amountKobo: 450000,
  },
  "vendor.refund_decided": { orderNumber: "afv-1001", amountKobo: 450000, approved: false },
  "vendor.affiliate_access_requested": { productTitle: "canva templates" },
  "vendor.file_scan_failed": {
    productId: "p-1",
    productTitle: "canva templates",
    verdict: "infected" as const,
  },
  "affiliate.commission_pending": {
    orderNumber: "afv-1001",
    productTitle: "canva templates",
    amountKobo: 45000,
  },
  "affiliate.commission_available": { amountKobo: 45000 },
  "affiliate.access_approved": { productTitle: "canva templates" },
  "affiliate.access_declined": { productTitle: "canva templates" },
  "affiliate.withdrawal_requested": { amountKobo: 250000 },
  "affiliate.withdrawal_approved": { amountKobo: 250000 },
  "affiliate.withdrawal_paid": { amountKobo: 250000 },
  "affiliate.withdrawal_failed": { amountKobo: 250000 },
  "affiliate.withdrawal_reversed": { amountKobo: 250000 },
  "affiliate.withdrawal_rejected": { amountKobo: 250000, reason: "The account was not verified." },
  "customer.receipt_ready": { orderId: "o-1", orderNumber: "afv-1001", productTitle: "canva templates" },
  "customer.refund_decided": {
    orderId: "o-1",
    orderNumber: "afv-1001",
    approved: true,
    amountKobo: 450000,
  },
  "customer.support_reply": {},
  "staff.withdrawal_pending": { reference: "wd-77", amountKobo: 250000 },
  "staff.dispute_opened": { disputeId: "d-1", orderNumber: "afv-1001", amountKobo: 450000 },
  "staff.dispute_due": { disputeId: "d-1", orderNumber: "afv-1001", state: "overdue" as const },
  "staff.reconciliation_mismatch": { day: "2026-12-05", mismatches: 3 },
  "staff.product_review": { productId: "p-1", productTitle: "canva templates" },
  "staff.vat_reminder": { period: "2026-11-01", state: "due" as const },
}

describe("the notification catalogue", () => {
  it("declares every kind exactly once", () => {
    const kinds = NOTIFICATION_CATALOG.map((entry) => entry.kind)

    expect(new Set(kinds).size).toBe(kinds.length)
    expect(kinds).toEqual([...NOTIFICATION_KINDS])
  })

  it("gives every kind an audience, a target, an icon and a tint", () => {
    for (const entry of NOTIFICATION_CATALOG) {
      expect(entry.audience.length, `${entry.kind} has no audience`).toBeGreaterThan(0)
      expect(entry.label.length, `${entry.kind} has no label`).toBeGreaterThan(0)
      expect(entry.description.length, `${entry.kind} has no description`).toBeGreaterThan(0)
      expect(entry.icon.length, `${entry.kind} has no icon`).toBeGreaterThan(0)
      expect(entry.tint.length, `${entry.kind} has no tint`).toBeGreaterThan(0)
      expect(entry.group.length, `${entry.kind} has no group`).toBeGreaterThan(0)
      expect(entry.channels.length, `${entry.kind} has no channel`).toBeGreaterThan(0)
      expect(entry.channels, `${entry.kind} sends on an unexpected channel`).not.toContain("push")
    }
  })

  it("builds a title and a body for every kind, and passes the copy gate", () => {
    for (const entry of NOTIFICATION_CATALOG) {
      const built = buildNotification(entry.kind, FULL_PAYLOADS[entry.kind])

      expect(built.title.length, `${entry.kind} has an empty title`).toBeGreaterThan(0)
      expect(built.body.length, `${entry.kind} has an empty body`).toBeGreaterThan(0)
      // The same two limits the table's CHECK enforces.
      expect(built.title.length, `${entry.kind} title is too long`).toBeLessThanOrEqual(TITLE_LIMIT)
      expect(built.body.length, `${entry.kind} body is too long`).toBeLessThanOrEqual(BODY_LIMIT)

      const issues = copyIssuesFor(built)
      expect(
        issues,
        `${entry.kind} fails the copy gate: ${issues.map((issue) => issue.rule).join(", ")}`,
      ).toEqual([])
    }
  })

  it("never puts an email address, a token or a link in a body", () => {
    for (const entry of NOTIFICATION_CATALOG) {
      const built = buildNotification(entry.kind, FULL_PAYLOADS[entry.kind])
      const text = `${built.title} ${built.body}`

      expect(text).not.toMatch(/@/)
      expect(text).not.toMatch(/https?:/)
      expect(text).not.toMatch(/\btoken\b/i)
      expect(text).not.toMatch(/[?&](token|code|key)=/i)
    }
  })

  it("locks money and security kinds, and leaves the optional ones switchable", () => {
    // Every withdrawal state, both refund decisions, the commission, and every
    // staff notice about money, plus the one security kind.
    for (const kind of [
      "vendor.refund_requested",
      "vendor.refund_decided",
      "vendor.file_scan_failed",
      "affiliate.commission_pending",
      "affiliate.commission_available",
      "affiliate.withdrawal_requested",
      "affiliate.withdrawal_approved",
      "affiliate.withdrawal_paid",
      "affiliate.withdrawal_failed",
      "affiliate.withdrawal_reversed",
      "affiliate.withdrawal_rejected",
      "customer.refund_decided",
      "staff.withdrawal_pending",
      "staff.dispute_opened",
      "staff.dispute_due",
      "staff.reconciliation_mismatch",
      "staff.vat_reminder",
    ] as const) {
      expect(canDisableKind(kind), `${kind} must be locked`).toBe(false)
      expect(mandatoryReasonFor(kind), `${kind} has no reason`).toBeTruthy()
    }

    // And the optional ones really are optional, with nothing to explain.
    for (const kind of [
      "vendor.sale",
      "vendor.product_approved",
      "vendor.affiliate_access_requested",
      "affiliate.access_approved",
      "customer.receipt_ready",
      "staff.product_review",
    ] as const) {
      expect(canDisableKind(kind), `${kind} must be switchable`).toBe(true)
      expect(mandatoryReasonFor(kind), `${kind} should have no reason`).toBeNull()
    }

    // The computed list is exactly the locked ones.
    expect([...MANDATORY_KINDS].sort()).toEqual(
      NOTIFICATION_CATALOG.filter((item) => !item.canDisable)
        .map((item) => item.kind)
        .sort(),
    )
  })

  it("recognises its own kinds and nothing else", () => {
    expect(isNotificationKind("vendor.sale")).toBe(true)
    expect(isNotificationKind("vendor.salee")).toBe(false)
    expect(isNotificationKind("")).toBe(false)
  })

  it("resolves a relative target for every kind", () => {
    for (const entry of NOTIFICATION_CATALOG) {
      const path = pathFor(entry.kind, FULL_PAYLOADS[entry.kind])

      expect(path, `${entry.kind} target`).toMatch(/^\/[^/]/)
      // A query is allowed (the reconciliation tab), a secret is not.
      expect(path, `${entry.kind} target carries a secret`).not.toMatch(
        /[?&](token|code|key|email|secret)=/i,
      )
      expect(path).not.toMatch(/\\/)
    }
  })

  it("offers staff kinds to staff only, and vendor kinds to vendors", () => {
    const customer = kindsForRoles(["customer"])
    const vendor = kindsForRoles(["vendor"])
    const affiliate = kindsForRoles(["affiliate"])
    const staff = kindsForRoles(["admin", "finance", "support", "moderator"])

    expect(customer).toContain("customer.receipt_ready")
    expect(customer).not.toContain("vendor.sale")
    expect(customer).not.toContain("staff.withdrawal_pending")

    expect(vendor).toContain("vendor.sale")
    expect(vendor).not.toContain("affiliate.withdrawal_paid")

    expect(affiliate).toContain("affiliate.commission_pending")
    expect(affiliate).not.toContain("vendor.refund_requested")

    expect(staff).toContain("staff.withdrawal_pending")
    expect(staff).toContain("staff.dispute_due")
    expect(staff).not.toContain("customer.support_reply")
  })
})

