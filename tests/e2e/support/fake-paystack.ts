import { createHmac } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

// A fake Paystack, in plain Node http with no dependency.
//
// It exists so the browser tests can drive the real app through a real payment
// without a real key and without real money. Two rules shape it:
//
//   1. It answers the documented shapes the real client parses, field for field.
//      tests/e2e/support/fake-paystack.contract.test.ts proves that by parsing
//      the fake's answers with the app's own Zod schemas, so the fake cannot
//      drift away from what the client accepts.
//   2. It signs its webhooks exactly as Paystack does, with the app's secret,
//      over the exact bytes it sends. A fake that skipped the signature would
//      test a route that does not exist.
//
// The pay page is what a browser sees instead of Paystack's checkout: a Pay
// button and a Fail button. Pay marks the transaction successful, delivers a
// signed charge.success and then redirects to the app's callback URL, which is
// the order Paystack uses too.

/** The subset of a transaction this fake models. */
interface FakeTransaction {
  id: number
  reference: string
  amountKobo: number
  currency: string
  status: "abandoned" | "success" | "failed"
  email: string
  callbackUrl: string
  channel: string | null
  paidAt: string | null
  gatewayResponse: string | null
  /** Overrides the amount a verify returns, for the mismatch scenario. */
  verifyAmountOverride: number | null
}

interface FakeTransfer {
  id: number
  transferCode: string
  reference: string
  amountKobo: number
  status: string
  recipient: string
  feeKobo: number
  reason: string
}

interface FakeRefund {
  id: number
  reference: string
  transactionReference: string
  amountKobo: number
  currency: string
  status: string
}

export interface FakePaystackOptions {
  /** The app's webhook endpoint, e.g. http://127.0.0.1:3000/api/paystack/webhook. */
  appWebhookUrl: string
  /** The secret key the app is configured with. Signs the legacy header. */
  secretKey: string
  /** When set, the fake also sends the newer Paystack-Signature header. */
  webhookSecret?: string
  /** The host the browser uses to reach this fake. Defaults to the bound address. */
  publicHost?: string
  /** Port to bind. 0 or absent picks a free one. */
  port?: number
}

export interface FakePaystackState {
  transactions: readonly {
    reference: string
    amountKobo: number
    status: string
    paidAt: string | null
  }[]
  transfers: readonly {
    reference: string
    amountKobo: number
    status: string
    transferCode: string
  }[]
  refunds: readonly { reference: string; amountKobo: number; status: string }[]
  /** Every webhook delivered, in order, without the body. */
  webhooks: readonly { event: string; status: number }[]
}

export interface FakePaystackControl {
  /** The base URL the app should be pointed at, e.g. http://127.0.0.1:4001. */
  readonly url: string
  /** Where the browser should go to pay for a reference. */
  payUrl: (reference: string) => string
  /** Make the next verify for a reference answer a different amount. */
  setVerifyAmount: (reference: string, amountKobo: number) => void
  /** Undo setVerifyAmount. */
  clearVerifyAmount: (reference: string) => void
  /** Make the next POST /transfer answer with a failed transfer. */
  failNextTransfer: (on: boolean) => void
  /** Deliver one signed webhook to the app, exactly as Paystack would. */
  fire: (event: string, data: Record<string, unknown>) => Promise<{ status: number }>
  /** A read-only snapshot, for assertions. */
  state: () => FakePaystackState
  /** Stop listening. */
  close: () => Promise<void>
}

const MAX_BODY_BYTES = 256 * 1024

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0

    request.on("data", (chunk: Buffer) => {
      size += chunk.length

      if (size > MAX_BODY_BYTES) {
        reject(new Error("request body too large"))
        request.destroy()

        return
      }

      chunks.push(chunk)
    })
    request.on("end", () => resolve(Buffer.concat(chunks)))
    request.on("error", reject)
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

async function readJsonObject(request: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readBody(request)

  if (raw.length === 0) {
    return {}
  }

  const parsed: unknown = JSON.parse(raw.toString("utf8"))

  if (!isRecord(parsed)) {
    throw new Error("expected a JSON object")
  }

  return parsed
}

function readString(body: Record<string, unknown>, key: string): string | null {
  const value = body[key]

  return typeof value === "string" && value !== "" ? value : null
}

function readInteger(body: Record<string, unknown>, key: string): number | null {
  const value = body[key]

  return typeof value === "number" && Number.isInteger(value) ? value : null
}

/**
 * An amount, which Paystack documents as a string in the subunit and which the
 * app sends as a string. A number is accepted too, so the control API can send
 * either.
 */
function readAmount(body: Record<string, unknown>, key: string): number | null {
  const value = body[key]

  if (typeof value === "number") {
    return Number.isInteger(value) ? value : null
  }

  if (typeof value === "string" && /^[0-9]+$/.test(value.trim())) {
    return Number(value.trim())
  }

  return null
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)

  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
  })
  response.end(text)
}

function sendHtml(response: ServerResponse, status: number, html: string): void {
  response.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "content-length": Buffer.byteLength(html),
  })
  response.end(html)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** The pay page a browser sees in place of Paystack's checkout. */
function payPage(reference: string, transaction: FakeTransaction | undefined): string {
  const amount = transaction === undefined ? "unknown" : (transaction.amountKobo / 100).toFixed(2)
  const status = transaction?.status ?? "unknown"

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fake Paystack</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <main>
      <h1>Fake Paystack</h1>
      <p data-testid="reference">Reference: <span id="reference">${escapeHtml(reference)}</span></p>
      <p data-testid="amount">Amount: NGN ${escapeHtml(amount)}</p>
      <p data-testid="status">Status: ${escapeHtml(status)}</p>
      <form method="post" action="/__pay">
        <input type="hidden" name="reference" value="${escapeHtml(reference)}" />
        <button type="submit" name="outcome" value="pay" data-testid="pay">Pay</button>
        <button type="submit" name="outcome" value="fail" data-testid="fail">Fail</button>
      </form>
    </main>
  </body>
</html>`
}

export async function startFakePaystack(
  options: FakePaystackOptions,
): Promise<FakePaystackControl> {
  const transactions = new Map<string, FakeTransaction>()
  const transfers = new Map<string, FakeTransfer>()
  const refunds = new Map<string, FakeRefund>()
  const webhooks: { event: string; status: number }[] = []

  let nextId = 1000
  let nextTransferCode = 1
  let failNextTransfer = false
  let boundOrigin = ""

  function origin(): string {
    if (options.publicHost !== undefined) {
      return options.publicHost.replace(/\/+$/, "")
    }

    return boundOrigin
  }

  /** The exact bytes Paystack would sign, and the signature over them. */
  function sign(body: string): { legacy: string; v1: string | null } {
    const legacy = createHmac("sha512", options.secretKey).update(body).digest("hex")

    if (options.webhookSecret === undefined) {
      return { legacy, v1: null }
    }

    const timestamp = Math.floor(Date.now() / 1000)
    const v1Signature = createHmac("sha512", options.webhookSecret)
      .update(Buffer.concat([Buffer.from(`${timestamp}.`, "utf8"), Buffer.from(body, "utf8")]))
      .digest("hex")

    return { legacy, v1: `t=${timestamp},v1=test:${v1Signature}` }
  }

  async function deliver(event: string, data: Record<string, unknown>): Promise<{ status: number }> {
    const body = JSON.stringify({ event, data })
    const signature = sign(body)
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(body)),
      "x-paystack-signature": signature.legacy,
      // Paystack's documented source address, so the allowlist path is exercised
      // when a deployment turns it on.
      "x-forwarded-for": "52.31.139.75",
    }

    if (signature.v1 !== null) {
      headers["paystack-signature"] = signature.v1
    }

    const response = await fetch(options.appWebhookUrl, { method: "POST", headers, body })
    // The body is deliberately not read: it can quote a customer, and nothing in
    // the tests needs it.
    const status = response.status
    await response.arrayBuffer()
    webhooks.push({ event, status })

    return { status }
  }

  function verifyPayload(transaction: FakeTransaction): unknown {
    return {
      status: true,
      data: {
        id: transaction.id,
        status: transaction.status,
        reference: transaction.reference,
        amount: transaction.verifyAmountOverride ?? transaction.amountKobo,
        currency: transaction.currency,
        fees: 0,
        channel: transaction.channel,
        paid_at: transaction.paidAt,
        gateway_response: transaction.gatewayResponse,
      },
    }
  }

  function transferPayload(transfer: FakeTransfer): unknown {
    return {
      status: true,
      data: {
        id: transfer.id,
        transfer_code: transfer.transferCode,
        reference: transfer.reference,
        status: transfer.status,
        amount: transfer.amountKobo,
        fee_charged: transfer.feeKobo,
      },
    }
  }

  /** The paged list shape, which the finance client walks page by page. */
  function paged<T>(items: readonly T[], url: URL): { data: readonly T[]; meta: unknown } {
    const perPage = Number(url.searchParams.get("perPage") ?? "50")
    const page = Number(url.searchParams.get("page") ?? "1")
    const size = Number.isFinite(perPage) && perPage > 0 ? Math.floor(perPage) : 50
    const index = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1
    const start = (index - 1) * size
    const slice = items.slice(start, start + size)

    return {
      data: slice,
      meta: {
        page: index,
        perPage: size,
        pageCount: Math.max(1, Math.ceil(items.length / size)),
      },
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", origin())
    const method = request.method ?? "GET"
    const path = url.pathname

    // ---- The browser's pay page ------------------------------------------
    if (method === "GET" && path === "/pay") {
      const reference = url.searchParams.get("reference") ?? ""
      sendHtml(response, 200, payPage(reference, transactions.get(reference)))

      return
    }

    if (method === "POST" && path === "/__pay") {
      const form = new URLSearchParams((await readBody(request)).toString("utf8"))
      const reference = form.get("reference") ?? ""
      const outcome = form.get("outcome") ?? "pay"
      const transaction = transactions.get(reference)

      if (transaction === undefined) {
        sendHtml(response, 404, "<p>Unknown reference</p>")

        return
      }

      if (outcome === "fail") {
        transaction.status = "failed"
        transaction.gatewayResponse = "Declined"

        const callback = new URL(transaction.callbackUrl)
        callback.searchParams.set("reference", reference)
        callback.searchParams.set("trxref", reference)
        response.writeHead(303, { location: callback.toString() })
        response.end()

        return
      }

      transaction.status = "success"
      transaction.paidAt = new Date().toISOString()
      transaction.gatewayResponse = "Approved"

      // Paystack delivers the webhook and redirects the browser; the app must
      // cope with either arriving first, so the order here is deliberate.
      await deliver("charge.success", {
        id: transaction.id,
        reference: transaction.reference,
        amount: transaction.amountKobo,
        currency: transaction.currency,
        status: "success",
        paid_at: transaction.paidAt,
        channel: transaction.channel ?? "card",
        fees: 0,
        customer: { email: transaction.email },
      })

      const callback = new URL(transaction.callbackUrl)
      callback.searchParams.set("reference", reference)
      callback.searchParams.set("trxref", reference)
      response.writeHead(303, { location: callback.toString() })
      response.end()

      return
    }

    // ---- The control API the tests use ------------------------------------
    if (path.startsWith("/__control/")) {
      const action = path.slice("/__control/".length)

      if (method === "POST" && action === "verify-amount") {
        const body = await readJsonObject(request)
        const reference = readString(body, "reference")
        const amount = readInteger(body, "amountKobo")
        const transaction = reference === null ? undefined : transactions.get(reference)

        if (transaction === undefined || amount === null) {
          sendJson(response, 400, { status: false, message: "reference and amountKobo required" })

          return
        }

        transaction.verifyAmountOverride = amount
        sendJson(response, 200, { status: true })

        return
      }

      if (method === "POST" && action === "clear-verify-amount") {
        const body = await readJsonObject(request)
        const reference = readString(body, "reference")
        const transaction = reference === null ? undefined : transactions.get(reference)

        if (transaction !== undefined) {
          transaction.verifyAmountOverride = null
        }

        sendJson(response, 200, { status: true })

        return
      }

      if (method === "POST" && action === "fail-next-transfer") {
        const body = await readJsonObject(request)
        failNextTransfer = body.on === true
        sendJson(response, 200, { status: true, failNextTransfer })

        return
      }

      if (method === "POST" && action === "webhook") {
        const body = await readJsonObject(request)
        const event = readString(body, "event")
        const data = body.data

        if (event === null || !isRecord(data)) {
          sendJson(response, 400, { status: false, message: "event and data required" })

          return
        }

        const result = await deliver(event, data)
        sendJson(response, 200, { status: true, appStatus: result.status })

        return
      }

      if (method === "POST" && action === "set-transaction-status") {
        const body = await readJsonObject(request)
        const reference = readString(body, "reference")
        const status = readString(body, "status")
        const transaction = reference === null ? undefined : transactions.get(reference)

        if (transaction === undefined || status === null) {
          sendJson(response, 400, { status: false, message: "reference and status required" })

          return
        }

        if (status === "success" || status === "failed" || status === "abandoned") {
          transaction.status = status
        }

        sendJson(response, 200, { status: true })

        return
      }

      if (method === "GET" && action === "state") {
        sendJson(response, 200, {
          transactions: [...transactions.values()].map((transaction) => ({
            reference: transaction.reference,
            amountKobo: transaction.amountKobo,
            status: transaction.status,
            paidAt: transaction.paidAt,
          })),
          transfers: [...transfers.values()].map((transfer) => ({
            reference: transfer.reference,
            amountKobo: transfer.amountKobo,
            status: transfer.status,
            transferCode: transfer.transferCode,
          })),
          refunds: [...refunds.values()].map((refund) => ({
            reference: refund.reference,
            amountKobo: refund.amountKobo,
            status: refund.status,
          })),
          webhooks,
        })

        return
      }

      sendJson(response, 404, { status: false, message: "unknown control action" })

      return
    }

    // ---- POST /transaction/initialize -------------------------------------
    if (method === "POST" && path === "/transaction/initialize") {
      const body = await readJsonObject(request)
      const email = readString(body, "email") ?? ""
      const amount = readAmount(body, "amount")
      const reference = readString(body, "reference")
      const callbackUrl = readString(body, "callback_url") ?? ""

      if (amount === null || reference === null) {
        sendJson(response, 400, { status: false, message: "amount and reference required" })

        return
      }

      if (transactions.has(reference)) {
        sendJson(response, 400, { status: false, message: "Duplicate reference" })

        return
      }

      nextId += 1
      const transaction: FakeTransaction = {
        id: nextId,
        reference,
        amountKobo: amount,
        currency: readString(body, "currency") ?? "NGN",
        status: "abandoned",
        email,
        callbackUrl,
        channel: "card",
        paidAt: null,
        gatewayResponse: null,
        verifyAmountOverride: null,
      }

      transactions.set(reference, transaction)

      sendJson(response, 200, {
        status: true,
        data: {
          authorization_url: `${origin()}/pay?reference=${encodeURIComponent(reference)}`,
          access_code: `ac_${reference}`,
          reference,
        },
      })

      return
    }

    // ---- GET /transaction/verify/:reference -------------------------------
    if (method === "GET" && path.startsWith("/transaction/verify/")) {
      const reference = decodeURIComponent(path.slice("/transaction/verify/".length))
      const transaction = transactions.get(reference)

      if (transaction === undefined) {
        sendJson(response, 404, { status: false, message: "Transaction not found" })

        return
      }

      sendJson(response, 200, verifyPayload(transaction))

      return
    }

    // ---- GET /transaction (paged list) ------------------------------------
    if (method === "GET" && path === "/transaction") {
      const status = url.searchParams.get("status")
      const items = [...transactions.values()]
        .filter((transaction) => status === null || transaction.status === status)
        .map((transaction) => ({
          id: transaction.id,
          status: transaction.status,
          reference: transaction.reference,
          amount: transaction.amountKobo,
          currency: transaction.currency,
          paid_at: transaction.paidAt,
          created_at: transaction.paidAt,
        }))
      const { data, meta } = paged(items, url)

      sendJson(response, 200, { status: true, data, meta })

      return
    }

    // ---- GET /balance ------------------------------------------------------
    if (method === "GET" && path === "/balance") {
      sendJson(response, 200, {
        status: true,
        data: [{ currency: "NGN", balance: 5_000_000 }],
      })

      return
    }

    // ---- GET /bank, /bank/resolve, POST /transferrecipient ----------------
    if (method === "GET" && path === "/bank") {
      sendJson(response, 200, {
        status: true,
        data: [{ name: "Fake Bank", code: "999", slug: "fake-bank", active: true }],
      })

      return
    }

    if (method === "GET" && path === "/bank/resolve") {
      sendJson(response, 200, {
        status: true,
        data: {
          account_name: url.searchParams.get("account_name_override") ?? "Ada Lovelace",
          account_number: url.searchParams.get("account_number") ?? "0000000000",
        },
      })

      return
    }

    if (method === "POST" && path === "/transferrecipient") {
      const body = await readJsonObject(request)
      const name = readString(body, "name") ?? "Ada Lovelace"

      sendJson(response, 200, {
        status: true,
        data: { recipient_code: `RCP_${name.replace(/\W+/g, "_")}`, name },
      })

      return
    }

    // ---- POST /transfer ----------------------------------------------------
    if (method === "POST" && path === "/transfer") {
      const body = await readJsonObject(request)
      const reference = readString(body, "reference")
      const amount = readAmount(body, "amount")
      const recipient = readString(body, "recipient")

      if (reference === null || amount === null || recipient === null) {
        sendJson(response, 400, { status: false, message: "reference, amount and recipient required" })

        return
      }

      const existing = transfers.get(reference)

      if (existing !== undefined) {
        // What Paystack does for a reference it has already accepted, and the
        // behaviour that makes a retried payout harmless.
        sendJson(response, 400, {
          status: false,
          message: "Duplicate reference: a transfer with this reference already exists",
        })

        return
      }

      nextTransferCode += 1
      const transfer: FakeTransfer = {
        id: nextId + nextTransferCode,
        transferCode: `TRF_${nextTransferCode}`,
        reference,
        amountKobo: amount,
        status: failNextTransfer ? "failed" : "success",
        recipient,
        feeKobo: 0,
        reason: readString(body, "reason") ?? "",
      }

      failNextTransfer = false
      transfers.set(reference, transfer)
      sendJson(response, 200, transferPayload(transfer))

      return
    }

    // ---- GET /transfer/verify/:reference ----------------------------------
    if (method === "GET" && path.startsWith("/transfer/verify/")) {
      const reference = decodeURIComponent(path.slice("/transfer/verify/".length))
      const transfer = transfers.get(reference)

      if (transfer === undefined) {
        sendJson(response, 404, { status: false, message: "Transfer not found" })

        return
      }

      sendJson(response, 200, transferPayload(transfer))

      return
    }

    // ---- POST /refund ------------------------------------------------------
    if (method === "POST" && path === "/refund") {
      const body = await readJsonObject(request)
      const transactionReference = readString(body, "transaction")
      const reference = readString(body, "reference")
      const amount = readAmount(body, "amount")
      const transaction =
        transactionReference === null ? undefined : transactions.get(transactionReference)

      if (transactionReference === null || reference === null || transaction === undefined) {
        sendJson(response, 400, { status: false, message: "transaction and reference required" })

        return
      }

      if (refunds.has(reference)) {
        sendJson(response, 400, { status: false, message: "Duplicate reference" })

        return
      }

      nextId += 1
      const refund: FakeRefund = {
        id: nextId,
        reference,
        transactionReference,
        amountKobo: amount ?? transaction.amountKobo,
        currency: transaction.currency,
        status: "pending",
      }

      refunds.set(reference, refund)

      sendJson(response, 200, {
        status: true,
        data: {
          id: refund.id,
          status: refund.status,
          amount: refund.amountKobo,
          currency: refund.currency,
          reference: refund.reference,
          transaction: { reference: refund.transactionReference },
        },
      })

      return
    }

    // ---- GET /refund (paged list) -----------------------------------------
    if (method === "GET" && path === "/refund") {
      const items = [...refunds.values()].map((refund) => ({
        id: refund.id,
        status: refund.status,
        amount: refund.amountKobo,
        currency: refund.currency,
        reference: refund.reference,
        created_at: new Date().toISOString(),
      }))
      const { data, meta } = paged(items, url)

      sendJson(response, 200, { status: true, data, meta })

      return
    }

    // ---- GET /settlement (paged list) -------------------------------------
    if (method === "GET" && path === "/settlement") {
      const items = [
        {
          id: 1,
          status: "success",
          currency: "NGN",
          total_amount: 0,
          effective_amount: 0,
          total_fees: 0,
          total_processed: 0,
          settlement_date: new Date().toISOString().slice(0, 10),
        },
      ]
      const { data, meta } = paged(items, url)

      sendJson(response, 200, { status: true, data, meta })

      return
    }

    // ---- GET /dispute/:id --------------------------------------------------
    if (method === "GET" && path.startsWith("/dispute/")) {
      const id = Number(path.slice("/dispute/".length))

      sendJson(response, 200, {
        status: true,
        data: {
          id: Number.isFinite(id) ? id : 1,
          status: "awaiting-merchant-feedback",
          resolution: null,
          dueAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
          resolvedAt: null,
          refund_amount: null,
          currency: "NGN",
          evidence: null,
          transaction: { reference: null, amount: null, currency: "NGN" },
        },
      })

      return
    }

    if (method === "POST" && path.startsWith("/dispute/") && path.endsWith("/evidence")) {
      await readBody(request)
      sendJson(response, 200, {
        status: true,
        data: { id: 1, dispute: 1, customer_email: null },
      })

      return
    }

    sendJson(response, 404, { status: false, message: `No route for ${method} ${path}` })
  }

  const server: Server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "unknown error"
      sendJson(response, 500, { status: false, message })
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      server.off("error", reject)
      resolve()
    })
  })

  const address = server.address() as AddressInfo
  boundOrigin = `http://127.0.0.1:${address.port}`

  return {
    url: origin(),
    payUrl: (reference: string) => `${origin()}/pay?reference=${encodeURIComponent(reference)}`,
    setVerifyAmount: (reference: string, amountKobo: number) => {
      const transaction = transactions.get(reference)

      if (transaction === undefined) {
        throw new Error(`fake paystack: no transaction ${reference}`)
      }

      transaction.verifyAmountOverride = amountKobo
    },
    clearVerifyAmount: (reference: string) => {
      const transaction = transactions.get(reference)

      if (transaction !== undefined) {
        transaction.verifyAmountOverride = null
      }
    },
    failNextTransfer: (on: boolean) => {
      failNextTransfer = on
    },
    fire: deliver,
    state: () => ({
      transactions: [...transactions.values()].map((transaction) => ({
        reference: transaction.reference,
        amountKobo: transaction.amountKobo,
        status: transaction.status,
        paidAt: transaction.paidAt,
      })),
      transfers: [...transfers.values()].map((transfer) => ({
        reference: transfer.reference,
        amountKobo: transfer.amountKobo,
        status: transfer.status,
        transferCode: transfer.transferCode,
      })),
      refunds: [...refunds.values()].map((refund) => ({
        reference: refund.reference,
        amountKobo: refund.amountKobo,
        status: refund.status,
      })),
      webhooks: [...webhooks],
    }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined || error === null ? resolve() : reject(error)))
      }),
  }
}
