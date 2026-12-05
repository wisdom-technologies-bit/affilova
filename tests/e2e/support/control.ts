import { hashAddress } from "./fake-brevo"

// The tests talk to the fakes over HTTP, not in-process.
//
// The app is started once by scripts/e2e/run.mjs against fixed ports, so the
// fakes have to outlive a single test file and be reachable from every worker.
// These two clients are the whole control surface the scenarios use, and they
// match the in-process interfaces in ./fake-paystack.ts and ./fake-brevo.ts.

export interface PaystackControl {
  url: string
  payUrl: (reference: string) => string
  setVerifyAmount: (reference: string, amountKobo: number) => Promise<void>
  clearVerifyAmount: (reference: string) => Promise<void>
  failNextTransfer: (on: boolean) => Promise<void>
  fire: (event: string, data: Record<string, unknown>) => Promise<{ status: number }>
  setTransactionStatus: (reference: string, status: string) => Promise<void>
  state: () => Promise<PaystackState>
}

export interface PaystackState {
  transactions: { reference: string; amountKobo: number; status: string; paidAt: string | null }[]
  transfers: { reference: string; amountKobo: number; status: string; transferCode: string }[]
  refunds: { reference: string; amountKobo: number; status: string }[]
  webhooks: { event: string; status: number }[]
}

export interface BrevoControl {
  url: string
  messagesFor: (address: string) => Promise<{ subject: string; html: string; text: string }[]>
  lastFor: (address: string) => Promise<{ subject: string; html: string; text: string } | null>
  countFor: (address: string) => Promise<number>
  failNext: (on: boolean) => Promise<void>
  failAll: (on: boolean) => Promise<void>
  subjects: () => Promise<string[]>
  reset: () => Promise<void>
}

async function post(base: string, path: string, body: unknown): Promise<unknown> {
  const response = await fetch(`${base.replace(/\/+$/, "")}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

  return response.json()
}

async function get(base: string, path: string): Promise<unknown> {
  const response = await fetch(`${base.replace(/\/+$/, "")}${path}`)

  return response.json()
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function paystackControl(baseUrl: string): PaystackControl {
  const base = baseUrl.replace(/\/+$/, "")

  return {
    url: base,
    payUrl: (reference: string) => `${base}/pay?reference=${encodeURIComponent(reference)}`,
    setVerifyAmount: async (reference, amountKobo) => {
      await post(base, "/__control/verify-amount", { reference, amountKobo })
    },
    clearVerifyAmount: async (reference) => {
      await post(base, "/__control/clear-verify-amount", { reference })
    },
    failNextTransfer: async (on) => {
      await post(base, "/__control/fail-next-transfer", { on })
    },
    setTransactionStatus: async (reference, status) => {
      await post(base, "/__control/set-transaction-status", { reference, status })
    },
    fire: async (event, data) => {
      const result = asRecord(await post(base, "/__control/webhook", { event, data }))
      const appStatus = result.appStatus

      return { status: typeof appStatus === "number" ? appStatus : 0 }
    },
    state: async () => {
      const result = asRecord(await get(base, "/__control/state"))

      return {
        transactions: Array.isArray(result.transactions)
          ? (result.transactions as PaystackState["transactions"])
          : [],
        transfers: Array.isArray(result.transfers)
          ? (result.transfers as PaystackState["transfers"])
          : [],
        refunds: Array.isArray(result.refunds) ? (result.refunds as PaystackState["refunds"]) : [],
        webhooks: Array.isArray(result.webhooks) ? (result.webhooks as PaystackState["webhooks"]) : [],
      }
    },
  }
}

export function brevoControl(baseUrl: string): BrevoControl {
  const base = baseUrl.replace(/\/+$/, "")

  return {
    url: base,
    messagesFor: async (address) => {
      const hash = hashAddress(address)
      // The control API exposes one message at a time; a test that needs several
      // asks for the count and then reads the last, which is enough for a code
      // or a link.
      const last = await get(base, `/__control/last?to=${hash}`)
      const record = asRecord(last)

      if (record.found !== true) {
        return []
      }

      return [
        {
          subject: typeof record.subject === "string" ? record.subject : "",
          html: typeof record.html === "string" ? record.html : "",
          text: typeof record.text === "string" ? record.text : "",
        },
      ]
    },
    lastFor: async (address) => {
      const hash = hashAddress(address)
      const record = asRecord(await get(base, `/__control/last?to=${hash}`))

      if (record.found !== true) {
        return null
      }

      return {
        subject: typeof record.subject === "string" ? record.subject : "",
        html: typeof record.html === "string" ? record.html : "",
        text: typeof record.text === "string" ? record.text : "",
      }
    },
    countFor: async (address) => {
      const hash = hashAddress(address)
      const record = asRecord(await get(base, `/__control/count?to=${hash}`))
      const count = record.count

      return typeof count === "number" ? count : 0
    },
    failNext: async (on) => {
      await post(base, "/__control/fail-next", { on })
    },
    failAll: async (on) => {
      await post(base, "/__control/fail-all", { on })
    },
    subjects: async () => {
      const record = asRecord(await get(base, "/__control/subjects"))
      const subjects = record.subjects

      return Array.isArray(subjects) ? subjects.filter((s): s is string => typeof s === "string") : []
    },
    reset: async () => {
      await post(base, "/__control/reset", {})
    },
  }
}
