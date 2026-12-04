// The evidence summary: the facts the system already holds, written as plain
// text a person can paste into Paystack or send to a bank.
//
// The allow-list is the whole design. A summary that grows a field nobody
// reviewed is how a buyer's address ends up in a chargeback file, so the input
// type below is the complete set of facts this function may read, and the
// output is built from it and nothing else.
//
// No IP address, no device data, no full buyer address, ever. The buyer's email
// is included only when the caller says so, and the caller is a person pressing
// a button that says what it does.

export interface EvidenceFacts {
  orderNumber: string
  amountKobo: bigint
  currency: string
  /** When Paystack confirmed the payment. */
  paidAt: Date | null
  productTitle: string
  /** The product's category, which is the "type" a support agent reads. */
  productType: string | null
  /** When the buyer's access was created, which is when delivery happened. */
  entitlementCreatedAt: Date | null
  downloads: number
  firstDownloadAt: Date | null
  lastDownloadAt: Date | null
  refunds: number
  refundedKobo: bigint
  /** The refund policy version the buyer accepted, when one was recorded. */
  refundPolicyVersion: string | null
  /** Present only for admin and finance; never printed unless asked for. */
  buyerEmail: string | null
  disputeOpenedAt: Date | null
  dueAt: Date | null
}

export interface EvidenceSummaryOptions {
  /**
   * Include the buyer's email. Off by default: the copied summary leaves the
   * address out unless a person explicitly chooses to include it.
   */
  includeBuyerEmail?: boolean
}

/** ₦12,500.00 from 1250000 kobo, without a float anywhere. */
export function formatKobo(kobo: bigint): string {
  const negative = kobo < BigInt(0)
  const absolute = negative ? -kobo : kobo
  const naira = absolute / BigInt(100)
  const koboPart = absolute % BigInt(100)
  const grouped = naira.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")

  return `${negative ? "-" : ""}₦${grouped}.${koboPart.toString().padStart(2, "0")}`
}

/** "9 November 2026, 14:05 (Lagos)" from an instant. Empty when there is none. */
export function formatLagos(value: Date | null): string {
  if (value === null || Number.isNaN(value.getTime())) {
    return "not recorded"
  }

  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  }).format(value)

  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Lagos",
  }).format(value)

  return `${date}, ${time} (Lagos)`
}

/** A product title is a sentence's worth of text, never a paragraph. */
function clampTitle(title: string): string {
  const trimmed = title.trim()

  if (trimmed.length <= 120) {
    return trimmed
  }

  return `${trimmed.slice(0, 117).trimEnd()}...`
}

function downloadLine(facts: EvidenceFacts): string {
  if (facts.downloads === 0) {
    return "Downloads: none recorded"
  }

  if (facts.downloads === 1) {
    return `Downloads: 1, at ${formatLagos(facts.firstDownloadAt)}`
  }

  return `Downloads: ${facts.downloads}, first at ${formatLagos(facts.firstDownloadAt)}, last at ${formatLagos(facts.lastDownloadAt)}`
}

function refundLine(facts: EvidenceFacts): string {
  if (facts.refunds === 0) {
    return "Refunds on this order: none"
  }

  return `Refunds on this order: ${facts.refunds}, ${formatKobo(facts.refundedKobo)} in total`
}

/**
 * The summary, as plain text.
 *
 * Line order is deliberate: what was bought, whether it was paid for, whether
 * it was delivered, then what has happened since. A reader answering a
 * chargeback wants those four questions answered in that order.
 */
export function buildEvidenceSummary(
  facts: EvidenceFacts,
  options: EvidenceSummaryOptions = {},
): string {
  const lines: string[] = []

  lines.push("Dispute evidence summary")
  lines.push("")
  lines.push(`Order: ${facts.orderNumber}`)
  lines.push(`Amount paid: ${formatKobo(facts.amountKobo)} ${facts.currency}`)
  lines.push(`Paid: ${formatLagos(facts.paidAt)}`)
  lines.push("")
  lines.push(`Product: ${clampTitle(facts.productTitle)}`)
  lines.push(`Product type: ${facts.productType ?? "not recorded"}`)
  lines.push("")
  lines.push(`Delivery: access created ${formatLagos(facts.entitlementCreatedAt)}`)
  lines.push(downloadLine(facts))
  lines.push(refundLine(facts))
  lines.push(`Refund policy accepted: ${facts.refundPolicyVersion ?? "not recorded"}`)
  lines.push("")
  lines.push(`Dispute opened: ${formatLagos(facts.disputeOpenedAt)}`)
  lines.push(`Evidence due: ${formatLagos(facts.dueAt)}`)

  if (options.includeBuyerEmail === true && facts.buyerEmail !== null) {
    lines.push(`Buyer email: ${facts.buyerEmail}`)
  }

  lines.push("")
  lines.push("Prepared from Affilova's own order, delivery and download records.")

  return lines.join("\n")
}

/**
 * The fields Paystack's Add Evidence endpoint takes, built from the same facts.
 *
 * customer_email and customer_name are the buyer's, because the endpoint asks
 * for them; customer_phone is not something this platform stores, so it is
 * passed in by the person sending the evidence and is never invented here.
 */
export interface EvidenceSubmission {
  customer_email: string
  customer_name: string
  customer_phone: string
  service_details: string
}

export function buildEvidenceSubmission(
  facts: EvidenceFacts,
  input: { customerPhone: string; includeBuyerEmail: boolean; customerName?: string | null },
): EvidenceSubmission {
  return {
    customer_email: facts.buyerEmail ?? "",
    customer_name: (input.customerName ?? "").trim(),
    customer_phone: input.customerPhone.trim(),
    service_details: buildEvidenceSummary(facts, { includeBuyerEmail: input.includeBuyerEmail }),
  }
}
