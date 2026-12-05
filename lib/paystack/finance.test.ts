import { describe, expect, it, vi } from "vitest"

import { createFinanceClient, MAX_PAGES, type FinanceClientOptions } from "./finance"

// The fixtures below are the sample responses from Paystack's own documentation
// (https://paystack.com/docs/api/dispute/, /transaction/, /settlement/ and
// /refund/), cut down to the fields this client reads. They are labelled as
// documentation samples, not recordings of this integration.

const DISPUTE_SAMPLE = {
  status: true,
  message: "Dispute retrieved",
  data: {
    id: 2867,
    refund_amount: null,
    currency: "NGN",
    status: "awaiting-merchant-feedback",
    resolution: null,
    dueAt: "2026-12-10T00:00:00.000Z",
    resolvedAt: null,
    evidence: null,
    attachments: "[]",
    note: null,
    transaction: {
      id: 5991760,
      status: "success",
      reference: "asjck8gf76zd1dr",
      amount: 39100,
      currency: "NGN",
      paid_at: "2017-11-09T00:01:56.000Z",
    },
    customer: { id: 10207, email: "shola@baddest.com" },
  },
}

const EVIDENCE_SAMPLE = {
  status: true,
  message: "Evidence created",
  data: {
    customer_email: "cus@gmail.com",
    customer_name: "Mensah King",
    customer_phone: "0802345167",
    service_details: "claim for buying product",
    dispute: 624,
    id: 21,
  },
}

const TRANSACTION_SAMPLE = {
  status: true,
  message: "Transactions retrieved",
  data: [
    {
      id: 4099260516,
      status: "success",
      reference: "re4lyvq3s3",
      amount: 40333,
      currency: "NGN",
      paid_at: "2024-08-22T09:15:02.000Z",
      created_at: "2024-08-22T09:14:24.000Z",
      channel: "card",
      customer: { email: "demo@test.com" },
    },
  ],
  meta: { next: "dW5kZWZpbmVkOjQwMTM3MDk2MzU=", previous: null, perPage: 50 },
}

const SETTLEMENT_SAMPLE = {
  status: true,
  message: "Settlements retrieved",
  data: [
    {
      id: 3090024,
      status: "success",
      currency: "NGN",
      total_amount: 995,
      effective_amount: 995,
      total_fees: 5,
      total_processed: 1000,
      settlement_date: "2022-11-09T00:00:00.000Z",
    },
    {
      id: 1986550,
      status: "pending",
      currency: "NGN",
      total_amount: 4975,
      total_fees: 25,
      total_processed: 5000,
      settlement_date: "2021-11-16T00:00:00.000Z",
    },
  ],
  meta: { total: 2, skipped: 0, perPage: 50, page: 1, pageCount: 1 },
}

const REFUND_SAMPLE = {
  status: true,
  message: "Refunds retrieved",
  data: [
    {
      id: 1,
      transaction: 1641,
      amount: 500000,
      currency: "NGN",
      status: "processed",
      reference: "my-refund-001",
      created_at: "2017-09-24T21:10:59.000Z",
    },
  ],
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

function options(): FinanceClientOptions {
  return {
    secretKey: "sk_test_finance",
    fetch: vi.fn() as unknown as typeof fetch,
    sleep: async () => undefined,
    retryDelaysMs: [1, 2],
  }
}

/** The mock, typed as the fetch the client takes. */
function mocked(handler: () => Promise<Response>) {
  return vi.fn(handler) as unknown as typeof fetch
}

describe("fetchDispute", () => {
  it("reads the documented dispute object, including dueAt", async () => {
    const fetch = mocked(async () => json(DISPUTE_SAMPLE))
    const client = createFinanceClient({ ...options(), fetch })

    const dispute = await client.fetchDispute(2867)

    expect(dispute.id).toBe(2867)
    expect(dispute.status).toBe("awaiting-merchant-feedback")
    expect(dispute.dueAt).toBe("2026-12-10T00:00:00.000Z")
    expect(dispute.amountKobo).toBe(BigInt(39100))
    expect(dispute.reference).toBe("asjck8gf76zd1dr")
    expect(dispute.hasEvidence).toBe(false)
  })

  it("sends the key in the header and never in the url", async () => {
    const fetch = mocked(async () => json(DISPUTE_SAMPLE))
    const client = createFinanceClient({ ...options(), fetch })

    await client.fetchDispute(2867)

    const [url, init] = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0] as [
      string,
      RequestInit,
    ]

    expect(url).toBe("https://api.paystack.co/dispute/2867")
    expect(url).not.toContain("sk_test")
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk_test_finance")
  })

  it("refuses a body that is not the documented shape rather than guessing", async () => {
    const fetch = mocked(async () => json({ status: true, data: { id: "2867" } }))
    const client = createFinanceClient({ ...options(), fetch })

    await expect(client.fetchDispute(2867)).rejects.toMatchObject({ code: "invalid_response" })
  })
})

describe("addDisputeEvidence", () => {
  it("posts the five documented fields and returns the evidence id", async () => {
    const fetch = mocked(async () => json(EVIDENCE_SAMPLE))
    const client = createFinanceClient({ ...options(), fetch })

    const result = await client.addDisputeEvidence({
      disputeId: 624,
      customerEmail: "ada@example.com",
      customerName: "Ada Okonkwo",
      customerPhone: "08012345678",
      serviceDetails: "Order AFV-2026-0042, paid, three downloads.",
    })

    expect(result).toEqual({ id: 21 })

    const [url, init] = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0] as [
      string,
      RequestInit,
    ]

    expect(url).toBe("https://api.paystack.co/dispute/624/evidence")
    expect(init.method).toBe("POST")
    expect(JSON.parse(init.body as string)).toEqual({
      customer_email: "ada@example.com",
      customer_name: "Ada Okonkwo",
      customer_phone: "08012345678",
      service_details: "Order AFV-2026-0042, paid, three downloads.",
    })
  })

  it("retries a rate limit, because Paystack says it did not process it", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({ status: false }, 429))
      .mockResolvedValueOnce(json(EVIDENCE_SAMPLE)) as unknown as typeof globalThis.fetch
    const client = createFinanceClient({ ...options(), fetch })

    await expect(
      client.addDisputeEvidence({
        disputeId: 624,
        customerEmail: "ada@example.com",
        customerName: "Ada",
        customerPhone: "0801",
        serviceDetails: "summary",
      }),
    ).resolves.toEqual({ id: 21 })

    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("does not retry a timeout: the evidence may already exist", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" })
    const fetch = mocked(async () => {
      throw abort
    })
    const client = createFinanceClient({ ...options(), fetch })

    await expect(
      client.addDisputeEvidence({
        disputeId: 624,
        customerEmail: "ada@example.com",
        customerName: "Ada",
        customerPhone: "0801",
        serviceDetails: "summary",
      }),
    ).rejects.toMatchObject({ code: "timeout" })

    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("never retries a 400", async () => {
    const fetch = mocked(async () => json({ status: false }, 400))
    const client = createFinanceClient({ ...options(), fetch })

    await expect(
      client.addDisputeEvidence({
        disputeId: 624,
        customerEmail: "ada@example.com",
        customerName: "Ada",
        customerPhone: "0801",
        serviceDetails: "summary",
      }),
    ).rejects.toMatchObject({ code: "bad_request", retryable: false })

    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe("the day reads", () => {
  it("asks only for successful transactions, inside the window, one page at a time", async () => {
    const fetch = mocked(async () => json(TRANSACTION_SAMPLE))
    const client = createFinanceClient({ ...options(), fetch })

    const rows = await client.listDayTransactions({
      from: new Date("2026-12-03T23:00:00.000Z"),
      to: new Date("2026-12-04T23:00:00.000Z"),
    })

    expect(rows).toEqual([
      {
        id: 4099260516,
        status: "success",
        reference: "re4lyvq3s3",
        amountKobo: BigInt(40333),
        currency: "NGN",
        paidAt: new Date("2024-08-22T09:15:02.000Z"),
      },
    ])

    const [url] = (fetch as unknown as { mock: { calls: [string][] } }).mock.calls[0] as [string]

    expect(url).toContain("status=success")
    expect(url).toContain("perPage=50")
    expect(url).toContain("from=2026-12-03T23%3A00%3A00.000Z")
  })

  it("stops on a short page, so a quiet day is one request", async () => {
    const fetch = mocked(async () => json(TRANSACTION_SAMPLE))
    const client = createFinanceClient({ ...options(), fetch })

    await client.listDayTransactions({ from: new Date(), to: new Date() })

    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("keeps paging while Paystack sends full pages, and stops at the cap", async () => {
    const full = {
      ...TRANSACTION_SAMPLE,
      data: Array.from({ length: 50 }, (_, index) => ({
        ...TRANSACTION_SAMPLE.data[0],
        id: index + 1,
        reference: `ref_${index + 1}`,
      })),
      meta: { perPage: 50 },
    }

    const fetch = mocked(async () => json(full))
    const client = createFinanceClient({ ...options(), fetch })

    const rows = await client.listDayTransactions({ from: new Date(), to: new Date() })

    expect(fetch).toHaveBeenCalledTimes(MAX_PAGES)
    expect(rows).toHaveLength(MAX_PAGES * 50)
  })

  it("reads settlements with the settled total and the fees", async () => {
    const fetch = mocked(async () => json(SETTLEMENT_SAMPLE))
    const client = createFinanceClient({ ...options(), fetch })

    const rows = await client.listDaySettlements({ from: new Date(), to: new Date() })

    expect(rows[0]).toEqual({
      id: 3090024,
      status: "success",
      currency: "NGN",
      settledKobo: BigInt(995),
      feesKobo: BigInt(5),
      processedKobo: BigInt(1000),
      settlementDate: "2022-11-09T00:00:00.000Z",
    })
    expect(rows[1]?.status).toBe("pending")
  })

  it("reads refunds by the reference we sent", async () => {
    const fetch = mocked(async () => json(REFUND_SAMPLE))
    const client = createFinanceClient({ ...options(), fetch })

    const rows = await client.listDayRefunds({ from: new Date(), to: new Date() })

    expect(rows).toEqual([
      { id: 1, status: "processed", amountKobo: BigInt(500000), reference: "my-refund-001" },
    ])
  })

  it("reports a Paystack outage as a typed error, never as an empty day", async () => {
    const fetch = mocked(async () => json({ status: false }, 503))
    const client = createFinanceClient({ ...options(), fetch })

    await expect(client.listDayTransactions({ from: new Date(), to: new Date() })).rejects.toMatchObject({
      code: "server_error",
    })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it("never puts a response body in an error message", async () => {
    const fetch = mocked(async () => json({ status: false, message: "customer ada@example.com" }, 400))
    const client = createFinanceClient({ ...options(), fetch })

    try {
      await client.listDayTransactions({ from: new Date(), to: new Date() })
      expect.unreachable("the call should have failed")
    } catch (error) {
      expect(String(error)).not.toContain("ada@example.com")
    }
  })
})
