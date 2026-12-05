// Transaction-level reconciliation: for one Lagos day, what Paystack says it
// took and what we say we sold, reference by reference.
//
// Pure. It is given the two lists, the day and "now", and it returns the
// mismatches. It never writes anything, never calls anything and never decides
// that a difference is fine: a person does that, on the screen, with a note.
//
// The one judgement it makes on its own is a courtesy: a transaction Paystack
// confirmed less than thirty minutes ago is left alone, because
// reconcile-pending already owns that window and flagging it would fill the
// queue with payments that are about to match themselves.

export const RECONCILIATION_ITEM_KINDS = [
  "paid_at_paystack_not_here",
  "paid_here_absent_at_paystack",
  "amount_differs",
  "currency_differs",
  "duplicate_reference",
  "refund_not_at_paystack",
  "settlement_total",
] as const

export type ReconciliationItemKind = (typeof RECONCILIATION_ITEM_KINDS)[number]

/** A payment Paystack is willing to call successful. */
export interface PaystackTransaction {
  reference: string
  /** The amount Paystack took, in kobo. */
  amountKobo: bigint
  currency: string
  status: string
  /** Paystack's own confirmation time; falls back to when it was created. */
  paidAt: Date | null
}

/** One of our orders, as the classifier needs it. */
export interface OurOrder {
  reference: string
  status: string
  amountKobo: bigint
  currency: string
  paidAt: Date | null
}

/** A refund we recorded, keyed by the reference we sent to Paystack. */
export interface OurRefund {
  reference: string
  orderReference: string
  amountKobo: bigint
}

/** A refund Paystack lists. */
export interface PaystackRefund {
  reference: string
  amountKobo: bigint
}

export interface SettlementComparison {
  /** What Paystack says it settled for the day, in kobo. */
  settledKobo: bigint
  /** What our own records say the day should have settled. */
  expectedKobo: bigint
}

export interface ReconciliationInput {
  /** The Lagos day being reconciled, as YYYY-MM-DD. */
  day: string
  paystack: readonly PaystackTransaction[]
  orders: readonly OurOrder[]
  refundsHere?: readonly OurRefund[]
  refundsAtPaystack?: readonly PaystackRefund[]
  settlement?: SettlementComparison | null
  now: Date
}

export interface ReconciliationItem {
  kind: ReconciliationItemKind
  reference: string
  expectedKobo: bigint
  actualKobo: bigint
}

export interface ReconciliationResult {
  /** How many Paystack transactions were looked at. */
  checked: number
  items: ReconciliationItem[]
}

/** The statuses of ours that mean the buyer has paid. */
const PAID_STATUSES = ["paid", "refunded", "disputed"] as const

/** Paystack's successful status. Everything else is not a payment. */
const PAYSTACK_SUCCESS = "success"

/** The window reconcile-pending owns. */
export const PENDING_GRACE_MS = 30 * 60 * 1000

function key(reference: string): string {
  return reference.trim()
}

/**
 * Classify one day.
 *
 * Every mismatch becomes one item, so the same reference can appear twice with
 * two different complaints (an amount that differs and a duplicate listing are
 * different questions). The unique key in the database is (day, kind,
 * reference), which is why the kind is part of the key.
 */
export function classifyDay(input: ReconciliationInput): ReconciliationResult {
  const items: ReconciliationItem[] = []
  const ourByReference = new Map<string, OurOrder>()

  for (const order of input.orders) {
    ourByReference.set(key(order.reference), order)
  }

  // Paystack's list, grouped by reference so a duplicate is visible.
  const paystackByReference = new Map<string, PaystackTransaction[]>()

  for (const transaction of input.paystack) {
    const reference = key(transaction.reference)

    if (reference === "") {
      continue
    }

    const existing = paystackByReference.get(reference)

    if (existing === undefined) {
      paystackByReference.set(reference, [transaction])
    } else {
      existing.push(transaction)
    }
  }

  let checked = 0

  for (const [reference, transactions] of paystackByReference) {
    const successes = transactions.filter((entry) => entry.status === PAYSTACK_SUCCESS)

    if (successes.length === 0) {
      // Nothing was taken under this reference, so there is nothing to match.
      continue
    }

    checked += successes.length

    const first = successes[0]

    if (first === undefined) {
      continue
    }

    // 1. The same reference twice. One payment, two rows: either a retried
    //    initialize that took money twice, or a listing we should not trust.
    if (successes.length > 1) {
      const total = successes.reduce((sum, entry) => sum + entry.amountKobo, BigInt(0))

      items.push({
        kind: "duplicate_reference",
        reference,
        expectedKobo: first.amountKobo,
        actualKobo: total,
      })
    }

    const order = ourByReference.get(reference)

    // 2. Paystack took money we have no paid order for.
    if (order === undefined || !PAID_STATUSES.includes(order.status as (typeof PAID_STATUSES)[number])) {
      const paidAt = first.paidAt

      // Inside the grace window, reconcile-pending is still allowed to fix it.
      if (paidAt !== null && input.now.getTime() - paidAt.getTime() < PENDING_GRACE_MS) {
        continue
      }

      items.push({
        kind: "paid_at_paystack_not_here",
        reference,
        expectedKobo: BigInt(0),
        actualKobo: first.amountKobo,
      })

      continue
    }

    // 3. Both sides have it. Do they agree?
    if (order.currency !== first.currency) {
      items.push({
        kind: "currency_differs",
        reference,
        expectedKobo: order.amountKobo,
        actualKobo: first.amountKobo,
      })

      continue
    }

    if (order.amountKobo !== first.amountKobo) {
      items.push({
        kind: "amount_differs",
        reference,
        expectedKobo: order.amountKobo,
        actualKobo: first.amountKobo,
      })
    }
  }

  // 4. We say paid, Paystack does not list a successful payment for the day.
  for (const order of input.orders) {
    const reference = key(order.reference)

    if (reference === "" || !PAID_STATUSES.includes(order.status as (typeof PAID_STATUSES)[number])) {
      continue
    }

    const transactions = paystackByReference.get(reference) ?? []
    const hasSuccess = transactions.some((entry) => entry.status === PAYSTACK_SUCCESS)

    if (!hasSuccess) {
      items.push({
        kind: "paid_here_absent_at_paystack",
        reference,
        expectedKobo: order.amountKobo,
        actualKobo: BigInt(0),
      })
    }
  }

  // 5. Refunds. Ours that Paystack does not show is the only class that can be
  //    read from both sides without guessing: their refund object carries the
  //    reference we sent it.
  const refundsAtPaystack = new Set((input.refundsAtPaystack ?? []).map((entry) => key(entry.reference)))

  for (const refund of input.refundsHere ?? []) {
    const reference = key(refund.reference)

    if (reference === "" || refundsAtPaystack.has(reference)) {
      continue
    }

    items.push({
      kind: "refund_not_at_paystack",
      reference: refund.orderReference,
      expectedKobo: refund.amountKobo,
      actualKobo: BigInt(0),
    })
  }

  // 6. The settled total, when the caller could read one.
  if (input.settlement !== undefined && input.settlement !== null) {
    if (input.settlement.settledKobo !== input.settlement.expectedKobo) {
      items.push({
        kind: "settlement_total",
        reference: input.day,
        expectedKobo: input.settlement.expectedKobo,
        actualKobo: input.settlement.settledKobo,
      })
    }
  }

  return { checked, items }
}

/** How a mismatch is described to a person, in one sentence, sentence case. */
export function describeKind(kind: ReconciliationItemKind): string {
  switch (kind) {
    case "paid_at_paystack_not_here":
      return "Paystack took this payment and we have no paid order for it."
    case "paid_here_absent_at_paystack":
      return "We recorded this as paid and Paystack does not list a successful payment for it."
    case "amount_differs":
      return "Both sides have this reference and the amounts do not agree."
    case "currency_differs":
      return "Both sides have this reference and the currencies do not agree."
    case "duplicate_reference":
      return "Paystack lists this reference more than once for the day."
    case "refund_not_at_paystack":
      return "We recorded a refund that Paystack does not show."
    case "settlement_total":
      return "The total Paystack settled for the day does not match what our records expect."
  }
}
