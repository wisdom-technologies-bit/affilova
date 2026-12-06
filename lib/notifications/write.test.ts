import { beforeEach, describe, expect, it, vi } from "vitest"

// Writing a notification, with a store that is not a database.
//
// The four promises a producer relies on:
//
//   * a write carries the catalogue's words and its relative path, so no caller
//     can invent either;
//   * a dedupe key is passed through untouched, which is what makes a retried job
//     write one row and not two;
//   * a store that throws is a false answer and one structured warning, never an
//     exception in the caller;
//   * a missing user id is a no-op, not a row for nobody.

const logged = vi.hoisted(() => [] as { event: string; data: Record<string, unknown> }[])

vi.mock("@/lib/logger", () => ({
  logger: {
    warn: (event: string, data: Record<string, unknown>) => logged.push({ event, data }),
    error: (event: string, data: Record<string, unknown>) => logged.push({ event, data }),
    info: () => undefined,
  },
}))

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => {
    throw new Error("the real client must not be used in this test")
  },
}))

import { BODY_LIMIT, TITLE_LIMIT } from "./catalog"

import { clampText, deliverNotification, deliverNotifications, type NotificationStore } from "./write"

interface Written {
  userId: string
  kind: string
  title: string
  body: string
  href: string
  dedupeKey: string | null
  optional: boolean
}

function recordingStore(options: { fail?: boolean } = {}): {
  store: NotificationStore
  written: Written[]
} {
  const written: Written[] = []

  return {
    written,
    store: {
      write: async (input) => {
        if (options.fail === true) {
          throw new Error("connection reset by peer")
        }

        written.push(input)

        return `id-${written.length}`
      },
    },
  }
}

beforeEach(() => {
  logged.length = 0
})

describe("deliverNotification", () => {
  it("writes the catalogue's words and its relative path", async () => {
    const { store, written } = recordingStore()

    const ok = await deliverNotification(
      {
        userId: "u-1",
        kind: "vendor.sale",
        payload: { orderNumber: "afv-1001", productTitle: "canva templates", amountKobo: 450000 },
        dedupeKey: "order_paid:o-1:vendor",
      },
      store,
    )

    expect(ok).toBe(true)
    expect(written).toHaveLength(1)
    expect(written[0]).toMatchObject({
      userId: "u-1",
      kind: "vendor.sale",
      href: "/sales",
      dedupeKey: "order_paid:o-1:vendor",
      optional: true,
    })
    expect(written[0]?.body).toContain("afv-1001")
    expect(written[0]?.body).not.toContain("@")
  })

  it("marks a mandatory kind as not optional", async () => {
    const { store, written } = recordingStore()

    await deliverNotification(
      { userId: "u-1", kind: "affiliate.withdrawal_paid", payload: { amountKobo: 250000 } },
      store,
    )

    expect(written[0]?.optional).toBe(false)
    expect(written[0]?.dedupeKey).toBeNull()
  })

  it("passes the same key twice, so the database can refuse the second row", async () => {
    const { store, written } = recordingStore()
    const input = {
      userId: "u-1",
      kind: "customer.receipt_ready" as const,
      payload: { orderId: "o-1", orderNumber: "afv-1001", productTitle: "canva templates" },
      dedupeKey: "order_paid:o-1:buyer",
    }

    await deliverNotification(input, store)
    await deliverNotification(input, store)

    expect(written.map((row) => row.dedupeKey)).toEqual([
      "order_paid:o-1:buyer",
      "order_paid:o-1:buyer",
    ])
  })

  it("answers false and logs a warning when the store fails", async () => {
    const { store } = recordingStore({ fail: true })

    const ok = await deliverNotification(
      { userId: "u-1", kind: "vendor.sale", payload: { orderNumber: "afv-1001", productTitle: "canva templates", amountKobo: 1 } },
      store,
    )

    expect(ok).toBe(false)
    expect(logged).toHaveLength(1)
    expect(logged[0]?.event).toBe("notification_write_failed")
    expect(Object.keys(logged[0]?.data ?? {}).sort()).toEqual(["kind", "reason"])
  })

  it("never logs the body, the order number or an address", async () => {
    const { store } = recordingStore({ fail: true })

    await deliverNotification(
      {
        userId: "u-1",
        kind: "vendor.sale",
        payload: { orderNumber: "afv-1001", productTitle: "canva templates", amountKobo: 1 },
      },
      store,
    )

    const serialised = JSON.stringify(logged)

    expect(serialised).not.toContain("afv-1001")
    expect(serialised).not.toContain("canva templates")
    expect(serialised).not.toContain("@")
  })

  it("is a no-op with no recipient", async () => {
    const { store, written } = recordingStore()

    expect(
      await deliverNotification(
        { userId: "   ", kind: "vendor.sale", payload: { orderNumber: "a", productTitle: "b", amountKobo: 1 } },
        store,
      ),
    ).toBe(false)
    expect(written).toHaveLength(0)
  })
})

describe("deliverNotifications", () => {
  it("writes one row per person, each with its own key", async () => {
    const { store, written } = recordingStore()

    const count = await deliverNotifications(
      {
        userIds: ["staff-1", "staff-2"],
        kind: "staff.withdrawal_pending",
        payload: { reference: "wd-77", amountKobo: 250000 },
        dedupeKey: (userId) => `withdrawal_requested:w-1:${userId}`,
      },
      store,
    )

    expect(count).toBe(2)
    expect(written.map((row) => row.dedupeKey)).toEqual([
      "withdrawal_requested:w-1:staff-1",
      "withdrawal_requested:w-1:staff-2",
    ])
  })

  it("counts what was written, not what was attempted", async () => {
    const store: NotificationStore = {
      write: async () => null,
    }

    expect(
      await deliverNotifications(
        {
          userIds: ["a", "b"],
          kind: "staff.vat_reminder",
          payload: { period: "2026-11-01", state: "due" },
          dedupeKey: (userId) => `vat:${userId}`,
        },
        store,
      ),
    ).toBe(0)
  })
})

describe("clampText", () => {
  it("leaves a short sentence alone", () => {
    expect(clampText("A sale was made", TITLE_LIMIT)).toBe("A sale was made")
  })

  it("cuts a long one on a word boundary, with an ellipsis", () => {
    const long = "a product title that keeps going and going and going far past any sensible limit for a notification body, twice over"

    const clamped = clampText(long, 60)

    expect(clamped.length).toBeLessThanOrEqual(60)
    expect(clamped.endsWith("…")).toBe(true)
    expect(clamped).not.toContain("  ")
  })

  it("cuts a single unbroken word rather than dropping the whole row", () => {
    const clamped = clampText("x".repeat(400), 40)

    expect(clamped.length).toBe(40)
    expect(clamped.endsWith("…")).toBe(true)
  })
})

describe("a payload longer than the table allows", () => {
  it("still writes a row that fits", async () => {
    const { store, written } = recordingStore()

    await deliverNotification(
      {
        userId: "u-1",
        kind: "vendor.sale",
        payload: {
          orderNumber: "afv-1001",
          productTitle: "an extremely long product title ".repeat(12),
          amountKobo: 450000,
        },
      },
      store,
    )

    expect(written[0]?.body.length).toBeLessThanOrEqual(BODY_LIMIT)
    expect(written[0]?.title.length).toBeLessThanOrEqual(TITLE_LIMIT)
  })
})
