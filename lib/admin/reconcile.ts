import "server-only"

import { logger } from "@/lib/logger"

import { classifyDay, type ReconciliationItem, type ReconciliationInput } from "./reconcile-transactions"

// The daily reconciliation.
//
// It asks Paystack what it holds, asks our own ledger the same question, and
// stores both numbers and the difference. It never fails the cron because the two
// disagree: a mismatch is information, not an outage, and a cron that returns 500
// would be retried and would store the same row again.
//
// What it does do is shout. A difference above the threshold is logged at error
// level, which lib/logger turns into a Sentry event, because a difference that
// big is either a missed webhook or a transfer we did not write.
//
// Since 20261204000200 it does a second thing: for the previous Lagos day it
// compares the individual transactions and stores every mismatch as a row a
// person can read and close. It flags. It never posts, edits or deletes a ledger
// entry, an order or a refund.

/** ₦1,000. Below this the difference is almost always a settlement in flight. */
export const RECONCILIATION_ALERT_KOBO = BigInt(100_000)

/** One day of transactions, already classified. */
export interface DayComparison {
  /** The Lagos day, as YYYY-MM-DD. */
  day: string
  transactionsChecked: number
  items: readonly ReconciliationItem[]
}

export interface ReconciliationRecord {
  providerBalanceKobo: bigint
  day: DayComparison | null
}

export interface ReconciliationDeps {
  balanceKobo: () => Promise<bigint>
  record: (input: ReconciliationRecord) => Promise<{ diffKobo: bigint; openItems: number }>
  /**
   * The transaction comparison for the previous Lagos day. Optional so a caller
   * that only wants the balance comparison (a test, a backfill) keeps working.
   */
  compareDay?: (day: string) => Promise<DayComparison>
  /** The finance recipients' alert. True when at least one email was sent. */
  notify?: (input: { day: string; diffKobo: bigint; openItems: number; mismatches: number }) => Promise<boolean>
  /** The previous Lagos day, as YYYY-MM-DD. */
  previousDay: string
}

export type ReconciliationOutcome =
  | {
      status: "recorded"
      ledgerKobo: bigint
      providerKobo: bigint
      diffKobo: bigint
      alerted: boolean
      transactionsChecked: number
      mismatches: number
      openItems: number
      notified: boolean
    }
  | { status: "unavailable"; reason: string }

function magnitude(value: bigint): bigint {
  return value < BigInt(0) ? -value : value
}

export async function runDailyReconciliation(deps: ReconciliationDeps): Promise<ReconciliationOutcome> {
  let providerKobo: bigint

  try {
    providerKobo = await deps.balanceKobo()
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown"

    // Paystack being unreachable is a normal morning. It is logged as a warning
    // and the run is skipped: there is no honest row to store without its number.
    logger.warn("reconciliation_balance_unavailable", { reason })

    return { status: "unavailable", reason }
  }

  // The transaction comparison. A failure here is an outage, not a mismatch: the
  // run is not stored (there is nothing honest to store), the caller's heartbeat
  // records the reason and the endpoint answers 500 so the scheduler retries.
  let day: DayComparison | null = null

  if (deps.compareDay !== undefined) {
    try {
      day = await deps.compareDay(deps.previousDay)
    } catch (error) {
      logger.error("reconciliation_transactions_unavailable", {
        day: deps.previousDay,
        code: error instanceof Error ? error.name : "unknown",
      })

      throw error
    }
  }

  const { diffKobo, openItems } = await deps.record({ providerBalanceKobo: providerKobo, day })
  const mismatches = day?.items.length ?? 0
  const alerted = magnitude(diffKobo) > RECONCILIATION_ALERT_KOBO

  if (alerted) {
    logger.error("reconciliation_difference", {
      diff_kobo: diffKobo.toString(),
      provider_balance_kobo: providerKobo.toString(),
      threshold_kobo: RECONCILIATION_ALERT_KOBO.toString(),
    })
  }

  // The alert email goes out when the balance difference is not zero, or when
  // anything from the day is still open. One email per run date, claimed in
  // email_log, so a rerun does not send it twice.
  let notified = false

  if (deps.notify !== undefined && (diffKobo !== BigInt(0) || openItems > 0)) {
    try {
      notified = await deps.notify({
        day: deps.previousDay,
        diffKobo,
        openItems,
        mismatches,
      })
    } catch (error) {
      // A failed alert is reported and does not undo the run.
      logger.error("reconciliation_alert_failed", { error })
    }
  }

  return {
    status: "recorded",
    ledgerKobo: providerKobo + diffKobo,
    providerKobo,
    diffKobo,
    alerted,
    transactionsChecked: day?.transactionsChecked ?? 0,
    mismatches,
    openItems,
    notified,
  }
}

/**
 * The real dependencies: Paystack's balance and its day of transactions, our
 * orders for the same day, and the function that stores the run.
 */
export async function dailyReconciliationDeps(previousDay: string): Promise<ReconciliationDeps> {
  const { getPaystackTransfers } = await import("@/lib/paystack/transfers")
  const { getFinanceClient } = await import("@/lib/paystack/finance")
  const db = await import("./db")
  const transfers = getPaystackTransfers()
  const finance = getFinanceClient()

  return {
    previousDay,
    balanceKobo: async () => {
      const balances = await transfers.getBalance()
      const naira = balances.find((entry) => entry.currency === "NGN")

      if (naira === undefined) {
        throw new Error("no_ngn_balance")
      }

      return BigInt(naira.balanceKobo)
    },

    compareDay: async (day) => {
      const window = lagosDayWindow(day)

      const [transactions, orders, refundsHere, refundsAtPaystack] = await Promise.all([
        finance.listDayTransactions(window),
        db.reconciliationOrders(day),
        db.reconciliationRefunds(day),
        finance.listDayRefunds(window),
      ])

      const input: ReconciliationInput = {
        day,
        paystack: transactions.map((entry) => ({
          reference: entry.reference,
          amountKobo: entry.amountKobo,
          currency: entry.currency,
          status: entry.status,
          paidAt: entry.paidAt,
        })),
        orders: orders.map((entry) => ({
          reference: entry.reference,
          status: entry.status,
          amountKobo: entry.amountKobo,
          currency: entry.currency,
          paidAt: entry.paidAt === null ? null : new Date(entry.paidAt),
        })),
        refundsHere: refundsHere.map((entry) => ({
          reference: entry.reference,
          orderReference: entry.orderReference,
          amountKobo: entry.amountKobo,
        })),
        refundsAtPaystack: refundsAtPaystack
          .filter((entry): entry is { reference: string; amountKobo: bigint; id: number; status: string } =>
            entry.reference !== null,
          )
          .map((entry) => ({ reference: entry.reference, amountKobo: entry.amountKobo })),
        // The settled total is compared only when Paystack answered with a
        // settled day. docs/reconciliation.md marks the expectation UNVERIFIED:
        // the documentation does not say which day a settlement covers.
        settlement: null,
        now: new Date(),
      }

      const result = classifyDay(input)

      return { day, transactionsChecked: result.checked, items: result.items }
    },

    record: (input) => db.recordDailyReconciliation(input),
  }
}

/**
 * The Lagos day as a UTC window: 00:00 to 24:00 in Africa/Lagos, which is
 * UTC+1 all year, so the window is 23:00 the day before to 23:00 the day.
 */
export function lagosDayWindow(day: string): { from: Date; to: Date } {
  const from = new Date(`${day}T00:00:00+01:00`)
  const to = new Date(from.getTime() + 24 * 60 * 60 * 1000)

  return { from, to }
}
