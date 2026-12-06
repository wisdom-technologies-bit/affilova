// The notification catalogue: every notification this product can send, defined
// once, in one place.
//
// Feature Standards 12.1 asks for exactly this. An event catalogue names, for
// each event: who receives it, on which channels, with which words, and whether
// the person may turn it off. This module is that catalogue, and it is the only
// place a kind, a title, a body, an icon or a destination is written. A producer
// that wants to notify somebody calls notify() with a kind and the facts, and
// nothing else: it cannot invent a sentence, and it cannot invent a kind.
//
// Three rules hold the file together:
//
//  1. A builder is pure. It takes facts (an order number, an amount, a product
//     title) and returns a title and a body. No clock, no database, no React, no
//     request. That is what lets lib/notifications/catalog.test.ts run every
//     builder through lib/email/copy-gate.ts without a browser or a network.
//
//  2. Money and security kinds cannot be turned off. A person may silence "a
//     sale was made"; nobody may silence "your withdrawal failed" or "a file you
//     uploaded was found infected". canDisable is the single answer, and both the
//     preferences screen and the database function read it.
//
//  3. A body carries an order number, an amount and a product title. Never an
//     email address, never a token, never a link containing one. The href is a
//     relative path with no query string that could carry a secret, and the
//     database checks its shape again.
//
// This module is imported by client components (the preferences list, the bell's
// icon map) as well as by the server, so it holds plain data and pure functions
// only. Icons are named by a string key and resolved on the client, because a
// React component cannot cross the server-to-client boundary.

import { formatNaira } from "@/lib/catalog/money"
import { checkCopy, type CopyIssue } from "@/lib/email/copy-gate"

/** The app a notification belongs to, which is the host its link opens on. */
export type NotificationApp = "affiliate" | "merchant" | "account" | "admin"

/**
 * Who may receive a kind. These are the product's own role names, so a person's
 * roles decide which kinds they can be sent and which rows the preferences
 * screen offers.
 */
export type NotificationAudience =
  | "vendor"
  | "affiliate"
  | "customer"
  | "admin"
  | "finance"
  | "support"
  | "moderator"

/** The channels the product sends on. Push and SMS are deliberately absent. */
export type NotificationChannel = "in_app" | "email"

/** An icon, by key. components/notifications/notification-icon.tsx resolves it. */
export type NotificationIconKey =
  | "receipt"
  | "package"
  | "check-circle"
  | "x-circle"
  | "arrow-counter-clockwise"
  | "currency"
  | "bank"
  | "warning"
  | "shield-warning"
  | "user-plus"
  | "chart-line"
  | "percent"
  | "chat-circle"
  | "flag"
  | "clock"

/** One of the five tint pairs, plus neutral. A tint is never the only signal. */
export type NotificationTint = "green" | "amber" | "blue" | "violet" | "neutral" | "rose"

/** The heading a kind is grouped under on the preferences screen. */
export type NotificationGroup = "Vendor" | "Affiliate" | "Customer" | "Staff"

/**
 * The facts each kind needs. A producer passes exactly these, so a body cannot
 * be built from something the caller happened to have lying around.
 *
 * Every field is a number, a string or a boolean: nothing here is a record, an
 * address or a token, and nothing here can be logged by accident.
 */
export type NotificationPayloads = {
  "vendor.sale": {
    orderNumber: string
    productTitle: string
    amountKobo: number
  }
  "vendor.product_approved": { productId: string; productTitle: string }
  "vendor.product_rejected": { productId: string; productTitle: string; reason: string }
  "vendor.refund_requested": { orderNumber: string; productTitle: string; amountKobo: number }
  "vendor.refund_decided": { orderNumber: string; amountKobo: number; approved: boolean }
  "vendor.affiliate_access_requested": { productTitle: string }
  "vendor.file_scan_failed": {
    productId: string
    productTitle: string
    verdict: "infected" | "rejected" | "needs_review" | "error"
  }
  "affiliate.commission_pending": {
    orderNumber: string
    productTitle: string
    amountKobo: number
  }
  "affiliate.commission_available": { amountKobo: number }
  "affiliate.access_approved": { productTitle: string }
  "affiliate.access_declined": { productTitle: string }
  "affiliate.withdrawal_requested": { amountKobo: number }
  "affiliate.withdrawal_approved": { amountKobo: number }
  "affiliate.withdrawal_paid": { amountKobo: number }
  "affiliate.withdrawal_failed": { amountKobo: number }
  "affiliate.withdrawal_reversed": { amountKobo: number }
  "affiliate.withdrawal_rejected": { amountKobo: number; reason: string | null }
  "customer.receipt_ready": { orderId: string; orderNumber: string; productTitle: string }
  "customer.refund_decided": {
    orderId: string
    orderNumber: string
    approved: boolean
    amountKobo: number
  }
  "customer.support_reply": Record<string, never>
  "staff.withdrawal_pending": { reference: string; amountKobo: number }
  "staff.dispute_opened": { disputeId: string; orderNumber: string; amountKobo: number }
  "staff.dispute_due": {
    disputeId: string
    orderNumber: string
    state: "open" | "due_soon" | "overdue"
  }
  "staff.reconciliation_mismatch": { day: string; mismatches: number }
  "staff.product_review": { productId: string; productTitle: string }
  "staff.vat_reminder": { period: string; state: "due" | "overdue" }
}

export type NotificationKind = keyof NotificationPayloads

/**
 * The longest title and body a notification may carry, in characters.
 *
 * A title is a sentence ("A sale was made"); a body is a product title, an order
 * number and an amount. Both limits are repeated in the migration as a CHECK, and
 * the writer clamps to them, so a vendor with a 300-character product name cannot
 * make a row the table refuses.
 */
export const TITLE_LIMIT = 120
export const BODY_LIMIT = 240

/** One built notification, ready to store. */
export interface NotificationText {
  title: string
  body: string
}

interface CatalogEntry<K extends NotificationKind> {
  kind: K
  /** The group heading on the preferences screen. */
  group: NotificationGroup
  /** The row's name on the preferences screen, sentence case. */
  label: string
  /** One line saying what the kind is for, on the preferences screen. */
  description: string
  /** Which roles may receive it. A person sees the kinds their roles allow. */
  audience: readonly NotificationAudience[]
  /** The host its link opens on. */
  app: NotificationApp
  /** The relative path its link opens. Never absolute, never a token. */
  path: (payload: NotificationPayloads[K]) => string
  icon: NotificationIconKey
  tint: NotificationTint
  /** At launch: in-app and email. No push, no SMS. */
  channels: readonly NotificationChannel[]
  /** False for money and security. A person may not silence those. */
  canDisable: boolean
  /** The words. Pure, and checked against the copy gate in the tests. */
  build: (payload: NotificationPayloads[K]) => NotificationText
}

function entry<K extends NotificationKind>(value: CatalogEntry<K>): CatalogEntry<K> {
  return value
}

// ---------------------------------------------------------------------------
// Vendor
// ---------------------------------------------------------------------------

const vendorEntries = [
  entry({
    kind: "vendor.sale",
    group: "Vendor",
    label: "A sale was made",
    description: "One of your products sold through an affiliate or your store.",
    audience: ["vendor"],
    app: "merchant",
    path: () => "/sales",
    icon: "receipt",
    tint: "green",
    channels: ["in_app", "email"],
    // Optional: a busy store may not want a row per sale. The receipt email is
    // separate and is not affected by this switch.
    canDisable: true,
    build: (payload) => ({
      title: "A sale was made",
      body: `${payload.productTitle}, order ${payload.orderNumber}, ${formatNaira(payload.amountKobo)}.`,
    }),
  }),
  entry({
    kind: "vendor.product_approved",
    group: "Vendor",
    label: "A product was approved",
    description: "Your product passed review and is on sale.",
    audience: ["vendor"],
    app: "merchant",
    path: (payload) => `/products/${payload.productId}`,
    icon: "check-circle",
    tint: "green",
    channels: ["in_app", "email"],
    canDisable: true,
    build: (payload) => ({
      title: "A product was approved",
      body: `${payload.productTitle} is live and can be promoted.`,
    }),
  }),
  entry({
    kind: "vendor.product_rejected",
    group: "Vendor",
    label: "A product was rejected",
    description: "A product did not pass review, with the reason.",
    audience: ["vendor"],
    app: "merchant",
    path: (payload) => `/products/${payload.productId}`,
    icon: "x-circle",
    tint: "rose",
    channels: ["in_app", "email"],
    canDisable: true,
    build: (payload) => ({
      title: "A product was rejected",
      body: `${payload.productTitle}: ${payload.reason}`,
    }),
  }),
  entry({
    kind: "vendor.refund_requested",
    group: "Vendor",
    label: "A refund was requested",
    description: "A buyer asked for their money back on one of your orders.",
    audience: ["vendor"],
    app: "merchant",
    path: () => "/sales",
    icon: "arrow-counter-clockwise",
    tint: "amber",
    channels: ["in_app", "email"],
    // Money: it cannot be turned off.
    canDisable: false,
    build: (payload) => ({
      title: "A refund was requested",
      body: `${payload.productTitle}, order ${payload.orderNumber}, ${formatNaira(payload.amountKobo)}.`,
    }),
  }),
  entry({
    kind: "vendor.refund_decided",
    group: "Vendor",
    label: "A refund was decided",
    description: "A refund on one of your orders was approved or declined.",
    audience: ["vendor"],
    app: "merchant",
    path: () => "/sales",
    icon: "currency",
    tint: "blue",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: payload.approved ? "A refund was approved" : "A refund was declined",
      body: `Order ${payload.orderNumber}, ${formatNaira(payload.amountKobo)}.`,
    }),
  }),
  entry({
    kind: "vendor.affiliate_access_requested",
    group: "Vendor",
    label: "An affiliate asked for access",
    description: "An affiliate asked to promote one of your approval-only products.",
    audience: ["vendor"],
    app: "merchant",
    path: () => "/affiliates",
    icon: "user-plus",
    tint: "violet",
    channels: ["in_app", "email"],
    canDisable: true,
    build: (payload) => ({
      title: "An affiliate asked for access",
      body: `Someone asked to promote ${payload.productTitle}.`,
    }),
  }),
  entry({
    kind: "vendor.file_scan_failed",
    group: "Vendor",
    label: "A product file did not pass the scan",
    description: "A file you uploaded was found infected, rejected or needs a person to look at it.",
    audience: ["vendor"],
    app: "merchant",
    path: (payload) => `/products/${payload.productId}`,
    icon: "shield-warning",
    tint: "rose",
    channels: ["in_app", "email"],
    // Security: it cannot be turned off.
    canDisable: false,
    build: (payload) => {
      const words: Record<typeof payload.verdict, string> = {
        infected: "was found infected",
        rejected: "was rejected by the scanner",
        needs_review: "needs a person to look at it",
        error: "could not be scanned",
      }

      return {
        title: "A product file did not pass the scan",
        body: `${payload.productTitle}: the file ${words[payload.verdict]}.`,
      }
    },
  }),
] as const

// ---------------------------------------------------------------------------
// Affiliate
// ---------------------------------------------------------------------------

const affiliateEntries = [
  entry({
    kind: "affiliate.commission_pending",
    group: "Affiliate",
    label: "A commission is pending",
    description: "An order you referred was paid, and your commission is on hold.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/earnings",
    icon: "currency",
    tint: "blue",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A commission is pending",
      body: `${payload.productTitle}, order ${payload.orderNumber}, ${formatNaira(payload.amountKobo)}.`,
    }),
  }),
  entry({
    kind: "affiliate.commission_available",
    group: "Affiliate",
    label: "A commission is available",
    description: "The hold ended, so the commission can be withdrawn.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/earnings",
    icon: "check-circle",
    tint: "green",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A commission is available",
      body: `${formatNaira(payload.amountKobo)} can be withdrawn now.`,
    }),
  }),
  entry({
    kind: "affiliate.access_approved",
    group: "Affiliate",
    label: "Access to a product was approved",
    description: "A vendor approved your request to promote a product.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/marketplace",
    icon: "check-circle",
    tint: "green",
    channels: ["in_app", "email"],
    canDisable: true,
    build: (payload) => ({
      title: "Access was approved",
      body: `You can promote ${payload.productTitle} now.`,
    }),
  }),
  entry({
    kind: "affiliate.access_declined",
    group: "Affiliate",
    label: "Access to a product was declined",
    description: "A vendor declined your request to promote a product.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/marketplace",
    icon: "x-circle",
    tint: "neutral",
    channels: ["in_app", "email"],
    canDisable: true,
    build: (payload) => ({
      title: "Access was declined",
      body: `${payload.productTitle} is not open to you.`,
    }),
  }),
  entry({
    kind: "affiliate.withdrawal_requested",
    group: "Affiliate",
    label: "A withdrawal was requested",
    description: "Your withdrawal request was received and is waiting to be approved.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/withdrawals",
    icon: "bank",
    tint: "neutral",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A withdrawal was requested",
      body: `${formatNaira(payload.amountKobo)} is waiting for approval.`,
    }),
  }),
  entry({
    kind: "affiliate.withdrawal_approved",
    group: "Affiliate",
    label: "A withdrawal was approved",
    description: "Your withdrawal was approved and will be sent to your bank.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/withdrawals",
    icon: "check-circle",
    tint: "green",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A withdrawal was approved",
      body: `${formatNaira(payload.amountKobo)} is on its way to your bank.`,
    }),
  }),
  entry({
    kind: "affiliate.withdrawal_paid",
    group: "Affiliate",
    label: "A withdrawal was paid",
    description: "The money left our account and reached your bank.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/withdrawals",
    icon: "bank",
    tint: "green",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A withdrawal was paid",
      body: `${formatNaira(payload.amountKobo)} reached your bank.`,
    }),
  }),
  entry({
    kind: "affiliate.withdrawal_failed",
    group: "Affiliate",
    label: "A withdrawal failed",
    description: "The bank did not accept the transfer, and the money is back in your balance.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/withdrawals",
    icon: "warning",
    tint: "rose",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A withdrawal failed",
      body: `${formatNaira(payload.amountKobo)} is back in your balance. Check your payout details.`,
    }),
  }),
  entry({
    kind: "affiliate.withdrawal_reversed",
    group: "Affiliate",
    label: "A withdrawal was reversed",
    description: "A paid withdrawal was returned by the bank and taken back into your balance.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/withdrawals",
    icon: "arrow-counter-clockwise",
    tint: "rose",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A withdrawal was reversed",
      body: `${formatNaira(payload.amountKobo)} was returned to your balance.`,
    }),
  }),
  entry({
    kind: "affiliate.withdrawal_rejected",
    group: "Affiliate",
    label: "A withdrawal was rejected",
    description: "A withdrawal was not approved, and the reason is shown.",
    audience: ["affiliate"],
    app: "affiliate",
    path: () => "/withdrawals",
    icon: "x-circle",
    tint: "rose",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A withdrawal was rejected",
      body:
        payload.reason === null
          ? `${formatNaira(payload.amountKobo)} stays in your balance.`
          : `${formatNaira(payload.amountKobo)} stays in your balance. ${payload.reason}`,
    }),
  }),
] as const

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

const customerEntries = [
  entry({
    kind: "customer.receipt_ready",
    group: "Customer",
    label: "A receipt is ready",
    description: "The receipt and download link for a purchase are ready.",
    audience: ["customer"],
    app: "account",
    path: (payload) => `/receipts/${payload.orderId}`,
    icon: "receipt",
    tint: "green",
    channels: ["in_app", "email"],
    canDisable: true,
    build: (payload) => ({
      title: "A receipt is ready",
      body: `${payload.productTitle}, order ${payload.orderNumber}.`,
    }),
  }),
  entry({
    kind: "customer.refund_decided",
    group: "Customer",
    label: "A refund was decided",
    description: "The refund you asked for was approved or declined.",
    audience: ["customer"],
    app: "account",
    path: (payload) => `/purchases/${payload.orderId}`,
    icon: "currency",
    tint: "blue",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: payload.approved ? "Your refund was approved" : "Your refund was declined",
      body: `Order ${payload.orderNumber}, ${formatNaira(payload.amountKobo)}.`,
    }),
  }),
  entry({
    kind: "customer.support_reply",
    group: "Customer",
    label: "Support replied",
    description: "A person on the support team answered your message.",
    audience: ["customer"],
    app: "account",
    path: () => "/support",
    icon: "chat-circle",
    tint: "violet",
    channels: ["in_app", "email"],
    canDisable: true,
    build: () => ({
      title: "Support replied",
      body: "Your message has an answer. Open support to read it.",
    }),
  }),
] as const

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

const staffEntries = [
  entry({
    kind: "staff.withdrawal_pending",
    group: "Staff",
    label: "A withdrawal is waiting for approval",
    description: "An affiliate asked for money and a person has to approve it.",
    audience: ["admin", "finance"],
    app: "admin",
    path: () => "/withdrawals",
    icon: "bank",
    tint: "amber",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A withdrawal is waiting for approval",
      body: `${formatNaira(payload.amountKobo)}, reference ${payload.reference}.`,
    }),
  }),
  entry({
    kind: "staff.dispute_opened",
    group: "Staff",
    label: "A dispute was opened",
    description: "A buyer disputed a payment and evidence is due.",
    audience: ["admin", "finance"],
    app: "admin",
    path: (payload) => `/transactions/disputes/${payload.disputeId}`,
    icon: "flag",
    tint: "rose",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A dispute was opened",
      body: `Order ${payload.orderNumber}, ${formatNaira(payload.amountKobo)}.`,
    }),
  }),
  entry({
    kind: "staff.dispute_due",
    group: "Staff",
    label: "A dispute is close to its deadline",
    description: "Evidence is due on a dispute, once per state.",
    audience: ["admin", "finance"],
    app: "admin",
    path: (payload) => `/transactions/disputes/${payload.disputeId}`,
    icon: "clock",
    tint: "amber",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => {
      const words: Record<typeof payload.state, string> = {
        open: "has been opened and evidence is due",
        due_soon: "is due within 48 hours",
        overdue: "is past its deadline",
      }

      return {
        title: "A dispute needs attention",
        body: `Order ${payload.orderNumber} ${words[payload.state]}.`,
      }
    },
  }),
  entry({
    kind: "staff.reconciliation_mismatch",
    group: "Staff",
    label: "A reconciliation run found mismatches",
    description: "The daily reconciliation did not agree with the provider.",
    audience: ["admin", "finance"],
    app: "admin",
    path: () => "/transactions?tab=reconciliation",
    icon: "chart-line",
    tint: "rose",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A reconciliation run found mismatches",
      body: `${payload.day}: ${payload.mismatches === 1 ? "1 mismatch" : `${payload.mismatches} mismatches`} to look at.`,
    }),
  }),
  entry({
    kind: "staff.product_review",
    group: "Staff",
    label: "A product is waiting for review",
    description: "A vendor submitted a product and it needs a decision.",
    audience: ["admin", "moderator"],
    app: "admin",
    path: (payload) => `/products/${payload.productId}`,
    icon: "package",
    tint: "violet",
    channels: ["in_app", "email"],
    canDisable: true,
    build: (payload) => ({
      title: "A product is waiting for review",
      body: `${payload.productTitle} was submitted.`,
    }),
  }),
  entry({
    kind: "staff.vat_reminder",
    group: "Staff",
    label: "A VAT reminder",
    description: "A VAT period is due or overdue.",
    audience: ["admin", "finance"],
    app: "admin",
    path: () => "/vat",
    icon: "percent",
    tint: "amber",
    channels: ["in_app", "email"],
    canDisable: false,
    build: (payload) => ({
      title: "A VAT reminder",
      body: `The ${payload.period} return ${payload.state === "overdue" ? "is overdue" : "is due"}.`,
    }),
  }),
] as const

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

/**
 * Every kind, in the order the preferences screen shows them: by group, then by
 * the order they are written above.
 *
 * The array is the source of truth for "which kinds exist"; the record below is
 * the same entries keyed by kind. A test checks that the two cannot drift.
 */
export const NOTIFICATION_CATALOG = [
  ...vendorEntries,
  ...affiliateEntries,
  ...customerEntries,
  ...staffEntries,
] as readonly CatalogEntry<NotificationKind>[]

export const NOTIFICATION_BY_KIND: Record<NotificationKind, CatalogEntry<NotificationKind>> =
  Object.fromEntries(
    NOTIFICATION_CATALOG.map((item) => [item.kind, item]),
  ) as Record<NotificationKind, CatalogEntry<NotificationKind>>

/** Every kind, as a list. Handed to the database so an unknown kind is ignored. */
export const NOTIFICATION_KINDS: readonly NotificationKind[] = NOTIFICATION_CATALOG.map(
  (item) => item.kind,
)

/** Every audience, in the order the preferences screen lists roles. */
export const NOTIFICATION_AUDIENCES: readonly NotificationAudience[] = [
  "vendor",
  "affiliate",
  "customer",
  "admin",
  "finance",
  "support",
  "moderator",
]

/** The groups, in display order. */
export const NOTIFICATION_GROUPS: readonly NotificationGroup[] = [
  "Vendor",
  "Affiliate",
  "Customer",
  "Staff",
]

export function isNotificationKind(value: string): value is NotificationKind {
  return Object.prototype.hasOwnProperty.call(NOTIFICATION_BY_KIND, value)
}

/**
 * The kinds a set of roles may receive, in catalogue order.
 *
 * A person with two roles sees the union: an account that is both a vendor and
 * an affiliate gets both lists. Staff kinds are only ever offered to staff,
 * because no other role is in their audience.
 */
export function kindsForRoles(roles: readonly string[]): readonly NotificationKind[] {
  const held = new Set(roles)

  return NOTIFICATION_CATALOG.filter((item) =>
    item.audience.some((audience) => held.has(audience)),
  ).map((item) => item.kind)
}

/** Whether a kind may be turned off. Money and security kinds may not. */
export function canDisableKind(kind: NotificationKind): boolean {
  return NOTIFICATION_BY_KIND[kind].canDisable
}

/** The relative path a notification of this kind opens. */
export function pathFor<K extends NotificationKind>(
  kind: K,
  payload: NotificationPayloads[K],
): string {
  return NOTIFICATION_BY_KIND[kind].path(payload)
}

/** The words for one notification. */
export function buildNotification<K extends NotificationKind>(
  kind: K,
  payload: NotificationPayloads[K],
): NotificationText {
  return NOTIFICATION_BY_KIND[kind].build(payload)
}

/**
 * A builder's output, judged by the same copy gate every email is judged by.
 *
 * The gate wants a subject, a preheader and the visible words, so the title is
 * the subject, the body is the preheader, and both together are the visible
 * text. A notification is a sentence a person reads, so it earns the same test.
 */
export function copyIssuesFor(text: NotificationText): CopyIssue[] {
  return checkCopy({
    subject: text.title,
    preheader: text.body,
    visibleText: `${text.title} ${text.body}`,
    plainText: `${text.title} ${text.body}`,
  })
}

// ---------------------------------------------------------------------------
// Why a kind cannot be switched off
// ---------------------------------------------------------------------------

/**
 * The kinds whose subject is money, and the one whose subject is security.
 *
 * Every kind with canDisable false is in one of these two lists, and a test
 * checks that: a mandatory kind with no reason would be a switch the preferences
 * screen cannot explain, which is worse than no switch at all.
 */
const MONEY_KINDS: readonly NotificationKind[] = [
  "vendor.refund_requested",
  "vendor.refund_decided",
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
]

const SECURITY_KINDS: readonly NotificationKind[] = ["vendor.file_scan_failed"]

const MONEY_REASON = "It is about money, so it always arrives."
const SECURITY_REASON = "It is a security notice, so it always arrives."

/**
 * The sentence the preferences screen shows beside a mandatory kind, or null
 * when the person may switch the kind off.
 */
export function mandatoryReasonFor(kind: NotificationKind): string | null {
  if (MONEY_KINDS.includes(kind)) {
    return MONEY_REASON
  }

  if (SECURITY_KINDS.includes(kind)) {
    return SECURITY_REASON
  }

  return null
}

/** Every kind that may not be switched off, for the database call. */
export const MANDATORY_KINDS: readonly NotificationKind[] = NOTIFICATION_CATALOG.filter(
  (item) => !item.canDisable,
).map((item) => item.kind)
