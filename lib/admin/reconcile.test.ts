import { beforeEach, describe, expect, it, vi } from "vitest"

const spies = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }))

vi.mock("@/lib/logger", () => ({ logger: { error: spies.error, warn: spies.warn, info: vi.fn() } }))
vi.mock("./db", () => ({ recordReconciliationRun: vi.fn() }))

import { lagosDayWindow, RECONCILIATION_ALERT_KOBO, runDailyReconciliation, type ReconciliationDeps } from "./reconcile"

function deps(overrides: Partial<ReconciliationDeps> = {}): ReconciliationDeps {
  return {
    previousDay: "2026-12-03",
    balanceKobo: async () => BigInt(1_000_000),
    record: async () => ({ diffKobo: BigInt(0), openItems: 0 }),
    ...overrides,
  }
}

describe("runDailyReconciliation", () => {
  const error = spies.error
  const warn = spies.warn

  beforeEach(() => {
    error.mockClear()
    warn.mockClear()
  })

  it("stores a matched run without shouting", async () => {
    const outcome = await runDailyReconciliation(deps())

    expect(outcome).toMatchObject({
      status: "recorded",
      ledgerKobo: BigInt(1_000_000),
      providerKobo: BigInt(1_000_000),
      diffKobo: BigInt(0),
      alerted: false,
      transactionsChecked: 0,
      mismatches: 0,
      openItems: 0,
    })
    expect(error).not.toHaveBeenCalled()
  })

  it("logs at error level when the difference is over the threshold, and still succeeds", async () => {
    const outcome = await runDailyReconciliation(
      deps({ record: async () => ({ diffKobo: RECONCILIATION_ALERT_KOBO + BigInt(1), openItems: 0 }) }),
    )

    expect(outcome.status).toBe("recorded")
    expect(outcome.status === "recorded" && outcome.alerted).toBe(true)
    expect(error).toHaveBeenCalledWith("reconciliation_difference", expect.objectContaining({ diff_kobo: "100001" }))
  })

  it("counts a negative difference by its size", async () => {
    const outcome = await runDailyReconciliation(
      deps({ record: async () => ({ diffKobo: -(RECONCILIATION_ALERT_KOBO + BigInt(5)), openItems: 0 }) }),
    )

    expect(outcome.status === "recorded" && outcome.alerted).toBe(true)
    expect(outcome.status === "recorded" && outcome.ledgerKobo).toBe(
      BigInt(1_000_000) - RECONCILIATION_ALERT_KOBO - BigInt(5),
    )
  })

  it("does not shout for a difference inside the threshold", async () => {
    const outcome = await runDailyReconciliation(
      deps({ record: async () => ({ diffKobo: RECONCILIATION_ALERT_KOBO, openItems: 0 }) }),
    )

    expect(outcome.status === "recorded" && outcome.alerted).toBe(false)
    expect(error).not.toHaveBeenCalled()
  })

  it("skips the run, with a warning, when Paystack cannot answer", async () => {
    const outcome = await runDailyReconciliation(
      deps({
        balanceKobo: async () => {
          throw new Error("paystack_down")
        },
        record: async () => {
          throw new Error("must not be called")
        },
      }),
    )

    expect(outcome).toEqual({ status: "unavailable", reason: "Error" })
    expect(warn).toHaveBeenCalledWith("reconciliation_balance_unavailable", { reason: "Error" })
    expect(error).not.toHaveBeenCalled()
  })

  it("classifies the day and stores what it found", async () => {
    const seen: unknown[] = []

    const outcome = await runDailyReconciliation(
      deps({
        compareDay: async (day) => ({
          day,
          transactionsChecked: 12,
          items: [
            { kind: "amount_differs", reference: "afv_1", expectedKobo: BigInt(1000), actualKobo: BigInt(900) },
          ],
        }),
        record: async (input) => {
          seen.push(input)
          return { diffKobo: BigInt(0), openItems: 1 }
        },
      }),
    )

    expect(seen).toHaveLength(1)
    expect(outcome).toMatchObject({ transactionsChecked: 12, mismatches: 1, openItems: 1 })
  })

  it("fails the run, and does not store it, when the transaction list is unavailable", async () => {
    const record = vi.fn()

    await expect(
      runDailyReconciliation(
        deps({
          compareDay: async () => {
            throw new Error("paystack_outage")
          },
          record,
        }),
      ),
    ).rejects.toThrow("paystack_outage")

    expect(record).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith(
      "reconciliation_transactions_unavailable",
      expect.objectContaining({ day: "2026-12-03" }),
    )
  })

  it("alerts the finance recipients when the difference is not zero", async () => {
    const notify = vi.fn(async () => true)

    const outcome = await runDailyReconciliation(
      deps({ record: async () => ({ diffKobo: BigInt(1), openItems: 0 }), notify }),
    )

    expect(notify).toHaveBeenCalledWith({
      day: "2026-12-03",
      diffKobo: BigInt(1),
      openItems: 0,
      mismatches: 0,
    })
    expect(outcome.status === "recorded" && outcome.notified).toBe(true)
  })

  it("alerts when anything from the day is still open, even with a zero difference", async () => {
    const notify = vi.fn(async () => true)

    await runDailyReconciliation(
      deps({ record: async () => ({ diffKobo: BigInt(0), openItems: 3 }), notify }),
    )

    expect(notify).toHaveBeenCalled()
  })

  it("sends nothing when the day agrees and nothing is open", async () => {
    const notify = vi.fn(async () => true)

    await runDailyReconciliation(deps({ notify }))

    expect(notify).not.toHaveBeenCalled()
  })

  it("keeps the run when the alert itself fails", async () => {
    const notify = vi.fn(async () => {
      throw new Error("brevo_down")
    })

    const outcome = await runDailyReconciliation(
      deps({ record: async () => ({ diffKobo: BigInt(500), openItems: 0 }), notify }),
    )

    expect(outcome.status).toBe("recorded")
    expect(outcome.status === "recorded" && outcome.notified).toBe(false)
    expect(error).toHaveBeenCalledWith("reconciliation_alert_failed", expect.anything())
  })
})

describe("lagosDayWindow", () => {
  it("is 00:00 to 24:00 in Lagos, which is UTC+1", () => {
    const window = lagosDayWindow("2026-12-03")

    expect(window.from.toISOString()).toBe("2026-12-02T23:00:00.000Z")
    expect(window.to.toISOString()).toBe("2026-12-03T23:00:00.000Z")
    expect(window.to.getTime() - window.from.getTime()).toBe(24 * 60 * 60 * 1000)
  })
})
