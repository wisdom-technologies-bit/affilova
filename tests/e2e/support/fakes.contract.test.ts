import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"

import { afterEach, describe, expect, it } from "vitest"

import { sendEmail } from "@/lib/email/brevo"
import { createFinanceClient } from "@/lib/paystack/finance"
import { createPaystackClient } from "@/lib/paystack/client"
import { verifyWebhookSignature } from "@/lib/paystack/signature"
import { createPaystackTransfers } from "@/lib/paystack/transfers"

import { startFakeBrevo, type FakeBrevoControl } from "./fake-brevo"
import { startFakePaystack, type FakePaystackControl } from "./fake-paystack"

// The fakes are only useful if the real client accepts their answers. This test
// proves exactly that: it starts the fake, then drives the app's own client
// against it, so the app's own Zod schemas are what parses every response.
//
// It is the reason the fakes can be trusted to model Paystack: a field the real
// schema requires, missing from the fake, fails here rather than in a browser
// test much later.

const SECRET = "sk_test_fake_0123456789abcdef0123456789abcdef"
const WEBHOOK_SECRET = "whsec_fake_0123456789abcdef0123456789abcdef"

let fake: FakePaystackControl | undefined
let brevo: FakeBrevoControl | undefined
const receivers: Server[] = []

afterEach(async () => {
  await fake?.close()
  await brevo?.close()
  fake = undefined
  brevo = undefined

  await Promise.all(
    receivers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        }),
    ),
  )
})

/** A receiver that stands in for the app's webhook route. */
async function startReceiver(): Promise<{ url: string; received: () => ReceivedDelivery[] }> {
  const deliveries: ReceivedDelivery[] = []
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      const raw = Buffer.concat(chunks)
      deliveries.push({
        raw,
        legacy: request.headers["x-paystack-signature"]?.toString() ?? null,
        v1: request.headers["paystack-signature"]?.toString() ?? null,
      })
      response.writeHead(200, { "content-type": "application/json" })
      response.end('{"received":true}')
    })
  })

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  receivers.push(server)

  const address = server.address() as AddressInfo

  return { url: `http://127.0.0.1:${address.port}/api/paystack/webhook`, received: () => deliveries }
}

interface ReceivedDelivery {
  raw: Buffer
  legacy: string | null
  v1: string | null
}

async function startPaystack(): Promise<FakePaystackControl> {
  const receiver = await startReceiver()
  const started = await startFakePaystack({
    appWebhookUrl: receiver.url,
    secretKey: SECRET,
    webhookSecret: WEBHOOK_SECRET,
  })
  fake = started

  return started
}

function clientFor(control: FakePaystackControl) {
  return createPaystackClient({ secretKey: SECRET, fetch: globalThis.fetch, baseUrl: control.url })
}

describe("the fake Paystack answers shapes the real client parses", () => {
  it("initialises a transaction", async () => {
    const control = await startPaystack()
    const client = clientFor(control)

    const initialized = await client.initializeTransaction({
      email: "buyer@example.test",
      amountKobo: 250_000,
      reference: "AFF-TEST-0001",
      currency: "NGN",
      callbackUrl: "http://127.0.0.1:3000/checkout/return",
      channels: ["card"],
      metadata: { orderId: "order-1" },
    })

    expect(initialized.reference).toBe("AFF-TEST-0001")
    expect(initialized.accessCode).toBe("ac_AFF-TEST-0001")
    expect(initialized.authorizationUrl).toBe(control.payUrl("AFF-TEST-0001"))
  })

  it("verifies a transaction", async () => {
    const control = await startPaystack()
    const client = clientFor(control)

    await client.initializeTransaction({
      email: "buyer@example.test",
      amountKobo: 250_000,
      reference: "AFF-TEST-0002",
      currency: "NGN",
      callbackUrl: "http://127.0.0.1:3000/checkout/return",
      channels: ["card"],
      metadata: {},
    })

    const verified = await client.verifyTransaction("AFF-TEST-0002")

    expect(verified.amountKobo).toBe(250_000)
    expect(verified.currency).toBe("NGN")
    expect(verified.status).toBe("abandoned")
    expect(verified.feesKobo).toBe(0)
  })

  it("reports an unknown reference as not found", async () => {
    const control = await startPaystack()
    const client = clientFor(control)

    await expect(client.verifyTransaction("AFF-TEST-MISSING")).rejects.toMatchObject({
      code: "not_found",
    })
  })

  it("honours the verify amount override, which is what the mismatch case needs", async () => {
    const control = await startPaystack()
    const client = clientFor(control)

    await client.initializeTransaction({
      email: "buyer@example.test",
      amountKobo: 250_000,
      reference: "AFF-TEST-0003",
      currency: "NGN",
      callbackUrl: "http://127.0.0.1:3000/checkout/return",
      channels: ["card"],
      metadata: {},
    })

    control.setVerifyAmount("AFF-TEST-0003", 1_000)

    const verified = await client.verifyTransaction("AFF-TEST-0003")

    expect(verified.amountKobo).toBe(1_000)
  })

  it("creates a refund and refuses a duplicate reference", async () => {
    const control = await startPaystack()
    const client = clientFor(control)

    await client.initializeTransaction({
      email: "buyer@example.test",
      amountKobo: 250_000,
      reference: "AFF-TEST-0004",
      currency: "NGN",
      callbackUrl: "http://127.0.0.1:3000/checkout/return",
      channels: ["card"],
      metadata: {},
    })

    const refund = await client.createRefund({
      transaction: "AFF-TEST-0004",
      reference: "REF-TEST-0004",
    })

    expect(refund.amountKobo).toBe(250_000)
    expect(refund.currency).toBe("NGN")
    expect(refund.reference).toBe("REF-TEST-0004")

    await expect(
      client.createRefund({ transaction: "AFF-TEST-0004", reference: "REF-TEST-0004" }),
    ).rejects.toMatchObject({ code: "bad_request" })
  })
})

describe("the fake Paystack transfer endpoints parse", () => {
  it("answers the balance, the bank list, a resolve and a transfer", async () => {
    const control = await startPaystack()
    const transfers = createPaystackTransfers({
      secretKey: SECRET,
      fetch: globalThis.fetch,
      baseUrl: control.url,
    })

    const balances = await transfers.getBalance()
    expect(balances[0]?.currency).toBe("NGN")

    const banks = await transfers.listBanks()
    expect(banks[0]?.code).toBe("999")

    const resolved = await transfers.resolveAccount({ accountNumber: "0000000000", bankCode: "999" })
    expect(resolved.accountNumber).toBe("0000000000")

    const recipient = await transfers.createRecipient({
      name: "Ada Lovelace",
      accountNumber: "0000000000",
      bankCode: "999",
    })
    expect(recipient.recipientCode.length).toBeGreaterThan(0)

    const transfer = await transfers.initiateTransfer({
      amountKobo: 50_000,
      recipientCode: recipient.recipientCode,
      reference: "PAYOUT-TEST-1",
      reason: "Affiliate payout",
    })
    expect(transfer.status).toBe("success")
    expect(transfer.amountKobo).toBe(50_000)

    const looked = await transfers.getTransferByReference("PAYOUT-TEST-1")
    expect(looked.reference).toBe("PAYOUT-TEST-1")
  })

  it("treats a duplicate transfer reference the way the client expects", async () => {
    const control = await startPaystack()
    const transfers = createPaystackTransfers({
      secretKey: SECRET,
      fetch: globalThis.fetch,
      baseUrl: control.url,
    })

    await transfers.initiateTransfer({
      amountKobo: 50_000,
      recipientCode: "RCP_1",
      reference: "PAYOUT-TEST-DUP",
      reason: "Affiliate payout",
    })

    const second = await transfers.initiateTransfer({
      amountKobo: 50_000,
      recipientCode: "RCP_1",
      reference: "PAYOUT-TEST-DUP",
      reason: "Affiliate payout",
    })

    // The client recognises the duplicate and reports it as already submitted,
    // rather than throwing. That is what makes a retried payout harmless.
    expect(second.alreadySubmitted).toBe(true)
  })

  it("can be told to fail the next transfer", async () => {
    const control = await startPaystack()
    const transfers = createPaystackTransfers({
      secretKey: SECRET,
      fetch: globalThis.fetch,
      baseUrl: control.url,
    })

    control.failNextTransfer(true)

    const transfer = await transfers.initiateTransfer({
      amountKobo: 50_000,
      recipientCode: "RCP_1",
      reference: "PAYOUT-TEST-FAIL",
      reason: "Affiliate payout",
    })

    expect(transfer.status).toBe("failed")
  })
})

describe("the fake Paystack finance endpoints parse", () => {
  it("answers the transaction list with pagination the client walks", async () => {
    const control = await startPaystack()
    const client = clientFor(control)

    for (const reference of ["AFF-LIST-1", "AFF-LIST-2"]) {
      await client.initializeTransaction({
        email: "buyer@example.test",
        amountKobo: 100_000,
        reference,
        currency: "NGN",
        callbackUrl: "http://127.0.0.1:3000/checkout/return",
        channels: ["card"],
        metadata: {},
      })
    }

    // The webhook alone does not move the fake's own ledger: in a real flow the
    // pay page marks the transaction and then delivers the webhook. Here the
    // status is set through the control API so the list has something to show.
    await fetch(`${control.url}/__control/set-transaction-status`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reference: "AFF-LIST-1", status: "success" }),
    })
    await control.fire("charge.success", { reference: "AFF-LIST-1", amount: 100_000, currency: "NGN" })

    const finance = createFinanceClient({
      secretKey: SECRET,
      fetch: globalThis.fetch,
      baseUrl: control.url,
    })

    const from = new Date(Date.now() - 86_400_000)
    const to = new Date(Date.now() + 86_400_000)
    const listed = await finance.listDayTransactions({ from, to })

    expect(listed.length).toBe(1)
    expect(listed[0]?.reference).toBe("AFF-LIST-1")
    expect(listed[0]?.amountKobo).toBe(BigInt(100_000))

    const refunds = await finance.listDayRefunds({ from, to })
    expect(refunds).toEqual([])

    const settlements = await finance.listDaySettlements({ from, to })
    expect(settlements.length).toBe(1)
  })

  it("answers a dispute and an evidence upload", async () => {
    const control = await startPaystack()
    const finance = createFinanceClient({
      secretKey: SECRET,
      fetch: globalThis.fetch,
      baseUrl: control.url,
    })

    const dispute = await finance.fetchDispute(2867)
    expect(dispute.id).toBe(2867)
    expect(dispute.status.length).toBeGreaterThan(0)

    const evidence = await finance.addDisputeEvidence({
      disputeId: 2867,
      customerEmail: "buyer@example.test",
      customerName: "Ada Lovelace",
      customerPhone: "0000000000",
      serviceDetails: "A download",
    })
    expect(evidence.id).toBeGreaterThan(0)
  })
})

describe("the fake Paystack signs its webhooks the way the app checks them", () => {
  it("delivers a signature the real verifier accepts", async () => {
    const receiver = await startReceiver()
    const control = await startFakePaystack({
      appWebhookUrl: receiver.url,
      secretKey: SECRET,
      webhookSecret: WEBHOOK_SECRET,
    })
    fake = control

    const result = await control.fire("charge.success", {
      reference: "AFF-SIG-1",
      amount: 250_000,
      currency: "NGN",
    })

    expect(result.status).toBe(200)

    const delivery = receiver.received()[0]
    expect(delivery).toBeDefined()

    if (delivery === undefined) {
      return
    }

    const checked = verifyWebhookSignature({
      rawBody: new Uint8Array(delivery.raw),
      legacySignature: delivery.legacy,
      v1Signature: delivery.v1,
      secretKey: SECRET,
      webhookSecret: WEBHOOK_SECRET,
    })

    expect(checked).toEqual({ ok: true, scheme: "legacy" })

    const v1Checked = verifyWebhookSignature({
      rawBody: new Uint8Array(delivery.raw),
      legacySignature: null,
      v1Signature: delivery.v1,
      secretKey: SECRET,
      webhookSecret: WEBHOOK_SECRET,
    })

    expect(v1Checked).toEqual({ ok: true, scheme: "v1" })
  })

  it("produces a signature that fails when the body is changed by one byte", async () => {
    const receiver = await startReceiver()
    const control = await startFakePaystack({
      appWebhookUrl: receiver.url,
      secretKey: SECRET,
    })
    fake = control

    await control.fire("charge.success", { reference: "AFF-SIG-2", amount: 250_000 })

    const delivery = receiver.received()[0]

    if (delivery === undefined) {
      throw new Error("no delivery")
    }

    const tampered = Buffer.from(delivery.raw)
    const lastIndex = tampered.length - 1
    tampered[lastIndex] = (tampered[lastIndex] ?? 0) ^ 0x01

    const checked = verifyWebhookSignature({
      rawBody: new Uint8Array(tampered),
      legacySignature: delivery.legacy,
      v1Signature: null,
      secretKey: SECRET,
    })

    expect(checked).toEqual({ ok: false, reason: "mismatch" })
  })

  it("serves a pay page with a Pay and a Fail button", async () => {
    const control = await startPaystack()
    const client = clientFor(control)

    await client.initializeTransaction({
      email: "buyer@example.test",
      amountKobo: 250_000,
      reference: "AFF-PAGE-1",
      currency: "NGN",
      callbackUrl: "http://127.0.0.1:3000/checkout/return",
      channels: ["card"],
      metadata: {},
    })

    const response = await fetch(control.payUrl("AFF-PAGE-1"))
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(html).toContain('data-testid="pay"')
    expect(html).toContain('data-testid="fail"')
    expect(html).toContain("AFF-PAGE-1")
  })
})

describe("the fake Brevo records what the real sender posts", () => {
  it("accepts a message from sendEmail and keeps the body by recipient hash", async () => {
    const started = await startFakeBrevo()
    brevo = started

    const result = await sendEmail(
      {
        to: "buyer@example.test",
        subject: "Your receipt",
        html: "<p>Receipt AFF-1</p>",
        text: "Receipt AFF-1",
        template: "receipt",
      },
      {
        apiKey: "xkeysib-fake",
        from: { name: "Affilova", email: "no-reply@affilova.test" },
        replyTo: null,
        fetch: globalThis.fetch,
        endpoint: started.endpoint,
        record: () => Promise.resolve(),
        isSuppressed: () => Promise.resolve(false),
      },
    )

    expect(result.ok).toBe(true)
    expect(started.countFor("buyer@example.test")).toBe(1)

    const message = started.lastFor("buyer@example.test")
    expect(message?.subject).toBe("Your receipt")
    expect(message?.html).toContain("AFF-1")
  })

  it("stores a hash, never the address", async () => {
    const started = await startFakeBrevo()
    brevo = started

    await sendEmail(
      {
        to: "secret-buyer@example.test",
        subject: "Your code",
        html: "<p>123456</p>",
        text: "123456",
        template: "step-up",
      },
      {
        apiKey: "xkeysib-fake",
        from: { name: "Affilova", email: "no-reply@affilova.test" },
        replyTo: null,
        fetch: globalThis.fetch,
        endpoint: started.endpoint,
        record: () => Promise.resolve(),
        isSuppressed: () => Promise.resolve(false),
      },
    )

    const response = await fetch(`${started.url}/__control/subjects`)
    const body: unknown = await response.json()
    const text = JSON.stringify(body)

    expect(text).not.toContain("secret-buyer@example.test")
  })

  it("reports a failure the sender can see, and retries it", async () => {
    const started = await startFakeBrevo()
    brevo = started
    started.failAll(true)

    const result = await sendEmail(
      {
        to: "buyer@example.test",
        subject: "Your receipt",
        html: "<p>Receipt</p>",
        text: "Receipt",
        template: "receipt",
      },
      {
        apiKey: "xkeysib-fake",
        from: { name: "Affilova", email: "no-reply@affilova.test" },
        replyTo: null,
        fetch: globalThis.fetch,
        endpoint: started.endpoint,
        sleep: () => Promise.resolve(),
        record: () => Promise.resolve(),
        isSuppressed: () => Promise.resolve(false),
      },
    )

    expect(result.ok).toBe(false)
    expect(started.countFor("buyer@example.test")).toBe(0)
  })
})
