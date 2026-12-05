import "server-only"

import { z } from "zod"

import { paystackBaseUrlOverride } from "@/lib/e2e"
import { getPaystackEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import {
  PAYSTACK_API_BASE,
  PAYSTACK_RETRY_DELAYS_MS,
  PAYSTACK_TIMEOUT_MS,
  PaystackError,
} from "@/lib/paystack/client"

// The Paystack calls the admin finance side needs: the dispute evidence, the
// transaction list, the settlements and the refunds.
//
// They live apart from lib/paystack/client.ts, which is the checkout path and is
// not changed by this work, but they follow exactly the same rules:
//
//   * the secret key travels only in the Authorization header, and is never
//     logged, returned or put in an error message;
//   * a response body is never logged, because it quotes a customer's address;
//   * every amount is an integer number of kobo, checked by a schema before it is
//     trusted, and a response that does not match the documented shape is an
//     error rather than a best guess;
//   * every call has a timeout and a typed failure, and a retry only where
//     sending the same request again cannot create a second record.

export const FINANCE_PAGE_SIZE = 50

/** A hard stop, so one bad day cannot page forever. */
export const MAX_PAGES = 20

const sleepDefault = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

export interface FinanceClientOptions {
  secretKey: string
  fetch: typeof fetch
  baseUrl?: string
  timeoutMs?: number
  retryDelaysMs?: readonly number[]
  sleep?: (ms: number) => Promise<void>
}

function statusError(status: number): PaystackError {
  if (status === 401 || status === 403) {
    return new PaystackError("unauthorized", "Paystack rejected the secret key.", { retryable: false, status })
  }

  if (status === 404) {
    return new PaystackError("not_found", "Paystack does not know that record.", { retryable: false, status })
  }

  if (status === 429) {
    return new PaystackError("rate_limited", "Paystack is rate limiting this integration.", {
      retryable: true,
      status,
    })
  }

  if (status >= 500) {
    return new PaystackError("server_error", "Paystack is unavailable right now.", { retryable: true, status })
  }

  return new PaystackError("bad_request", "Paystack refused the request.", { retryable: false, status })
}

// ---------------------------------------------------------------------------
// Documented shapes. Only the fields used here; Paystack sends much more.
// ---------------------------------------------------------------------------

const disputeSchema = z.object({
  status: z.literal(true),
  data: z.object({
    id: z.number().int(),
    status: z.string(),
    resolution: z.string().nullish(),
    dueAt: z.string().nullish(),
    resolvedAt: z.string().nullish(),
    refund_amount: z.number().int().nullish(),
    currency: z.string().nullish(),
    evidence: z.unknown().nullish(),
    transaction: z
      .object({
        reference: z.string().nullish(),
        amount: z.number().int().nullish(),
        currency: z.string().nullish(),
      })
      .nullish(),
  }),
})

const evidenceSchema = z.object({
  status: z.literal(true),
  data: z.object({
    id: z.number().int(),
    dispute: z.number().int().nullish(),
    customer_email: z.string().nullish(),
  }),
})

const transactionListSchema = z.object({
  status: z.literal(true),
  data: z.array(
    z.object({
      id: z.number(),
      status: z.string(),
      reference: z.string(),
      amount: z.number().int(),
      currency: z.string().nullish(),
      paid_at: z.string().nullish(),
      created_at: z.string().nullish(),
    }),
  ),
  meta: z
    .object({
      page: z.number().int().nullish(),
      pageCount: z.number().int().nullish(),
      perPage: z.number().int().nullish(),
    })
    .nullish(),
})

const settlementListSchema = z.object({
  status: z.literal(true),
  data: z.array(
    z.object({
      id: z.number(),
      status: z.string(),
      currency: z.string().nullish(),
      total_amount: z.number().int().nullish(),
      effective_amount: z.number().int().nullish(),
      total_fees: z.number().int().nullish(),
      total_processed: z.number().int().nullish(),
      settlement_date: z.string().nullish(),
    }),
  ),
  meta: z
    .object({
      page: z.number().int().nullish(),
      pageCount: z.number().int().nullish(),
    })
    .nullish(),
})

const refundListSchema = z.object({
  status: z.literal(true),
  data: z.array(
    z.object({
      id: z.number(),
      status: z.string(),
      amount: z.number().int(),
      currency: z.string().nullish(),
      reference: z.string().nullish(),
      created_at: z.string().nullish(),
    }),
  ),
  meta: z
    .object({
      page: z.number().int().nullish(),
      pageCount: z.number().int().nullish(),
    })
    .nullish(),
})

// ---------------------------------------------------------------------------
// The typed answers
// ---------------------------------------------------------------------------

export interface DisputeEvidenceInput {
  disputeId: number
  customerEmail: string
  customerName: string
  customerPhone: string
  serviceDetails: string
  deliveryDate?: string
}

export interface DisputeRecord {
  id: number
  status: string
  resolution: string | null
  dueAt: string | null
  resolvedAt: string | null
  refundAmountKobo: bigint | null
  currency: string | null
  reference: string | null
  amountKobo: bigint | null
  hasEvidence: boolean
}

export interface PaystackDayTransaction {
  id: number
  status: string
  reference: string
  amountKobo: bigint
  currency: string
  paidAt: Date | null
}

export interface PaystackSettlement {
  id: number
  status: string
  currency: string
  settledKobo: bigint
  feesKobo: bigint
  processedKobo: bigint
  settlementDate: string | null
}

export interface PaystackRefundRecord {
  id: number
  status: string
  amountKobo: bigint
  reference: string | null
}

export interface FinanceClient {
  fetchDispute: (disputeId: number) => Promise<DisputeRecord>
  addDisputeEvidence: (input: DisputeEvidenceInput) => Promise<{ id: number }>
  listDayTransactions: (input: { from: Date; to: Date }) => Promise<PaystackDayTransaction[]>
  listDaySettlements: (input: { from: Date; to: Date }) => Promise<PaystackSettlement[]>
  listDayRefunds: (input: { from: Date; to: Date }) => Promise<PaystackRefundRecord[]>
}

export function createFinanceClient(options: FinanceClientOptions): FinanceClient {
  const baseUrl = options.baseUrl ?? PAYSTACK_API_BASE
  const timeoutMs = options.timeoutMs ?? PAYSTACK_TIMEOUT_MS
  const retryDelaysMs = options.retryDelaysMs ?? PAYSTACK_RETRY_DELAYS_MS
  const sleep = options.sleep ?? sleepDefault

  async function send(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown },
  ): Promise<unknown> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await options.fetch(`${baseUrl.replace(/\/+$/, "")}${path}`, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${options.secretKey}`,
          "Content-Type": "application/json",
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: controller.signal,
        cache: "no-store",
      })

      if (!response.ok) {
        throw statusError(response.status)
      }

      const text = await response.text()

      try {
        return JSON.parse(text) as unknown
      } catch {
        throw new PaystackError("invalid_response", "Paystack sent a body that is not JSON.", {
          retryable: false,
          status: response.status,
        })
      }
    } catch (error) {
      if (error instanceof PaystackError) {
        throw error
      }

      if (error instanceof Error && error.name === "AbortError") {
        throw new PaystackError("timeout", "Paystack did not answer in time.", { retryable: true })
      }

      throw new PaystackError("network", "Paystack could not be reached.", { retryable: true })
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * A GET, retried with backoff. A GET is safe to send twice, which is why the
   * reads retry and the write below does not retry a timeout.
   */
  async function getJson<S extends z.ZodTypeAny>(path: string, schema: S, operation: string): Promise<z.infer<S>> {
    let attempt = 0

    for (;;) {
      try {
        const raw = await send(path, { method: "GET" })
        const parsed = schema.safeParse(raw)

        if (!parsed.success) {
          logger.error("paystack_unexpected_response", {
            operation,
            issues: parsed.error.issues.length,
            error: parsed.error,
          })

          throw new PaystackError("invalid_response", "Paystack sent an unexpected response.", {
            retryable: false,
          })
        }

        return parsed.data
      } catch (error) {
        const retryable = error instanceof PaystackError && error.retryable
        const delay = retryDelaysMs[attempt]

        if (!retryable || delay === undefined) {
          throw error
        }

        logger.warn("paystack_read_retry", {
          operation,
          attempt: attempt + 1,
          code: error instanceof PaystackError ? error.code : "unknown",
        })

        attempt += 1
        await sleep(delay)
      }
    }
  }

  async function collect<T>(
    fetchPage: (page: number) => Promise<{ rows: T[]; pageCount: number | null }>,
  ): Promise<T[]> {
    const rows: T[] = []

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const answer = await fetchPage(page)

      rows.push(...answer.rows)

      // A short page is the last page. pageCount, when Paystack sends it, is
      // the other stop; the cap is the one that always holds.
      if (answer.rows.length < FINANCE_PAGE_SIZE) {
        break
      }

      if (answer.pageCount !== null && page >= answer.pageCount) {
        break
      }
    }

    return rows
  }

  function window(from: Date, to: Date): string {
    return `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`
  }

  return {
    async fetchDispute(disputeId) {
      const parsed = await getJson(`/dispute/${encodeURIComponent(String(disputeId))}`, disputeSchema, "fetch_dispute")

      return {
        id: parsed.data.id,
        status: parsed.data.status,
        resolution: parsed.data.resolution ?? null,
        dueAt: parsed.data.dueAt ?? null,
        resolvedAt: parsed.data.resolvedAt ?? null,
        refundAmountKobo:
          parsed.data.refund_amount === null || parsed.data.refund_amount === undefined
            ? null
            : BigInt(parsed.data.refund_amount),
        currency: parsed.data.currency ?? null,
        reference: parsed.data.transaction?.reference ?? null,
        amountKobo:
          parsed.data.transaction?.amount === null || parsed.data.transaction?.amount === undefined
            ? null
            : BigInt(parsed.data.transaction.amount),
        hasEvidence: parsed.data.evidence !== null && parsed.data.evidence !== undefined,
      }
    },

    /**
     * Add Evidence. A POST that creates a record, so it is retried only when
     * Paystack itself says it did not process the request (a rate limit or a
     * server error). A timeout is not retried: the record may exist, and a
     * second one would be a duplicate the provider keeps.
     */
    async addDisputeEvidence(input) {
      const path = `/dispute/${encodeURIComponent(String(input.disputeId))}/evidence`
      const body = {
        customer_email: input.customerEmail,
        customer_name: input.customerName,
        customer_phone: input.customerPhone,
        service_details: input.serviceDetails,
        ...(input.deliveryDate === undefined ? {} : { delivery_date: input.deliveryDate }),
      }

      let attempt = 0

      for (;;) {
        try {
          const raw = await send(path, { method: "POST", body })
          const parsed = evidenceSchema.safeParse(raw)

          if (!parsed.success) {
            logger.error("paystack_unexpected_response", {
              operation: "add_evidence",
              issues: parsed.error.issues.length,
              error: parsed.error,
            })

            throw new PaystackError("invalid_response", "Paystack sent an unexpected response.", {
              retryable: false,
            })
          }

          // safeParse answers { success, data }, and data is the envelope, so
          // the evidence id is one level further in.
          return { id: parsed.data.data.id }
        } catch (error) {
          const code = error instanceof PaystackError ? error.code : "unknown"
          const delay = retryDelaysMs[attempt]
          const safeToRepeat = code === "rate_limited" || code === "server_error"

          if (!(error instanceof PaystackError) || !error.retryable || !safeToRepeat || delay === undefined) {
            throw error
          }

          logger.warn("paystack_evidence_retry", { attempt: attempt + 1, code })

          attempt += 1
          await sleep(delay)
        }
      }
    },

    async listDayTransactions({ from, to }) {
      const rows = await collect(async (page) => {
        const parsed = await getJson(
          `/transaction?status=success&perPage=${FINANCE_PAGE_SIZE}&page=${page}&${window(from, to)}`,
          transactionListSchema,
          "list_transactions",
        )

        return {
          rows: parsed.data.map((row) => ({
            id: row.id,
            status: row.status,
            reference: row.reference,
            amountKobo: BigInt(row.amount),
            currency: row.currency ?? "NGN",
            paidAt: parseDate(row.paid_at ?? row.created_at ?? null),
          })),
          pageCount: parsed.meta?.pageCount ?? null,
        }
      })

      return rows
    },

    async listDaySettlements({ from, to }) {
      return collect(async (page) => {
        const parsed = await getJson(
          `/settlement?perPage=${FINANCE_PAGE_SIZE}&page=${page}&${window(from, to)}`,
          settlementListSchema,
          "list_settlements",
        )

        return {
          rows: parsed.data.map((row) => ({
            id: row.id,
            status: row.status,
            currency: row.currency ?? "NGN",
            settledKobo: BigInt(row.total_amount ?? 0),
            feesKobo: BigInt(row.total_fees ?? 0),
            processedKobo: BigInt(row.total_processed ?? 0),
            settlementDate: row.settlement_date ?? null,
          })),
          pageCount: parsed.meta?.pageCount ?? null,
        }
      })
    },

    async listDayRefunds({ from, to }) {
      return collect(async (page) => {
        const parsed = await getJson(
          `/refund?perPage=${FINANCE_PAGE_SIZE}&page=${page}&${window(from, to)}`,
          refundListSchema,
          "list_refunds",
        )

        return {
          rows: parsed.data.map((row) => ({
            id: row.id,
            status: row.status,
            amountKobo: BigInt(row.amount),
            reference: row.reference ?? null,
          })),
          pageCount: parsed.meta?.pageCount ?? null,
        }
      })
    },
  }
}

function parseDate(value: string | null): Date | null {
  if (value === null) {
    return null
  }

  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

/** The configured client, built on first use so a build never reads a key. */
export function getFinanceClient(): FinanceClient {
  const env = getPaystackEnv()
  // Guarded test seam (lib/e2e.ts): undefined in every real deployment.
  const baseUrl = paystackBaseUrlOverride()

  return createFinanceClient({
    secretKey: env.PAYSTACK_SECRET_KEY,
    fetch: globalThis.fetch,
    ...(baseUrl === undefined ? {} : { baseUrl }),
  })
}
