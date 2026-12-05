import { createHash } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

// A fake Brevo, in plain Node http with no dependency.
//
// It exists so a test can read the one-time code or the access link that a real
// email would carry, without a real inbox and without a real provider.
//
// The address is stored as a hash, never as an address, for the same reason the
// app hashes it: a test log that quotes a buyer's email is the leak this whole
// codebase is careful about. A test that needs to read one message for one
// recipient computes the same hash and asks for it by hash.
//
// Nothing here is ever printed by a test. The helpers in ./email.ts take a code
// or a link out of a body and hand it straight to the browser.

interface StoredEmail {
  toHash: string
  subject: string
  html: string
  text: string
  receivedAt: number
  /** The template the app names in its own log line, when it sent one. */
  tags: readonly string[]
}

export interface FakeBrevoControl {
  /** The base URL to give the app, e.g. http://127.0.0.1:4002. */
  readonly url: string
  /** The full endpoint the app posts to. */
  readonly endpoint: string
  /** The hash a test uses to ask for one recipient's mail. */
  hash: (address: string) => string
  /** Every message sent to one address, oldest first. */
  messagesFor: (address: string) => readonly {
    subject: string
    html: string
    text: string
  }[]
  /** The most recent message sent to one address, or null. */
  lastFor: (address: string) => { subject: string; html: string; text: string } | null
  /** How many messages one address received. */
  countFor: (address: string) => number
  /** Make the next send answer 500, so the app's failure path is exercised. */
  failNext: (on: boolean) => void
  /** Make every send answer 500 until cleared. */
  failAll: (on: boolean) => void
  /** Every subject sent, in order. Never a recipient. */
  subjects: () => readonly string[]
  /** Forget everything. */
  reset: () => void
  /** Stop listening. */
  close: () => Promise<void>
}

export interface FakeBrevoOptions {
  port?: number
  publicHost?: string
}

const MAX_BODY_BYTES = 512 * 1024

/** The same shape the app uses for its suppression hash: lowercase, sha-256 hex. */
export function hashAddress(address: string): string {
  return createHash("sha256").update(address.trim().toLowerCase(), "utf8").digest("hex")
}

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

function readString(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)

  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
  })
  response.end(text)
}

/** The one recipient address in a Brevo payload, or null. */
function recipientOf(body: Record<string, unknown>): string | null {
  const to = body.to

  if (!Array.isArray(to) || to.length === 0) {
    return null
  }

  const first: unknown = to[0]

  if (!isRecord(first)) {
    return null
  }

  return readString(first.email)
}

function tagsOf(body: Record<string, unknown>): string[] {
  const tags = body.tags

  if (!Array.isArray(tags)) {
    return []
  }

  return tags.filter((tag): tag is string => typeof tag === "string")
}

export async function startFakeBrevo(options: FakeBrevoOptions = {}): Promise<FakeBrevoControl> {
  const emails: StoredEmail[] = []
  let failNext = false
  let failAll = false
  let boundOrigin = ""
  let nextMessageId = 1

  function origin(): string {
    if (options.publicHost !== undefined) {
      return options.publicHost.replace(/\/+$/, "")
    }

    return boundOrigin
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", origin())
    const method = request.method ?? "GET"
    const path = url.pathname

    if (path.startsWith("/__control/")) {
      const action = path.slice("/__control/".length)

      if (method === "POST" && action === "fail-next") {
        const raw = await readBody(request)
        const parsed: unknown = raw.length === 0 ? {} : JSON.parse(raw.toString("utf8"))
        failNext = isRecord(parsed) && parsed.on === true
        sendJson(response, 200, { status: true, failNext })

        return
      }

      if (method === "POST" && action === "fail-all") {
        const raw = await readBody(request)
        const parsed: unknown = raw.length === 0 ? {} : JSON.parse(raw.toString("utf8"))
        failAll = isRecord(parsed) && parsed.on === true
        sendJson(response, 200, { status: true, failAll })

        return
      }

      if (method === "POST" && action === "reset") {
        emails.length = 0
        failNext = false
        failAll = false
        sendJson(response, 200, { status: true })

        return
      }

      if (method === "GET" && action === "last") {
        const toHash = url.searchParams.get("to") ?? ""
        const matches = emails.filter((email) => email.toHash === toHash)
        const last = matches.at(-1)

        sendJson(
          response,
          200,
          last === undefined
            ? { found: false }
            : { found: true, subject: last.subject, html: last.html, text: last.text },
        )

        return
      }

      if (method === "GET" && action === "count") {
        const toHash = url.searchParams.get("to") ?? ""
        sendJson(response, 200, {
          count: emails.filter((email) => email.toHash === toHash).length,
        })

        return
      }

      if (method === "GET" && action === "subjects") {
        sendJson(response, 200, { subjects: emails.map((email) => email.subject) })

        return
      }

      sendJson(response, 404, { status: false, message: "unknown control action" })

      return
    }

    if (method === "POST" && path === "/v3/smtp/email") {
      const raw = await readBody(request)

      if (failAll || failNext) {
        failNext = false
        // Brevo's shape for a server-side failure. The app retries this one.
        sendJson(response, 500, { code: "internal_error", message: "fake brevo failure" })

        return
      }

      const parsed: unknown = JSON.parse(raw.toString("utf8"))

      if (!isRecord(parsed)) {
        sendJson(response, 400, { code: "bad_request", message: "expected an object" })

        return
      }

      const recipient = recipientOf(parsed)

      if (recipient === null) {
        sendJson(response, 400, { code: "bad_request", message: "a recipient is required" })

        return
      }

      emails.push({
        toHash: hashAddress(recipient),
        subject: readString(parsed.subject) ?? "",
        html: readString(parsed.htmlContent) ?? "",
        text: readString(parsed.textContent) ?? "",
        receivedAt: Date.now(),
        tags: tagsOf(parsed),
      })

      nextMessageId += 1
      sendJson(response, 201, { messageId: `<fake-${nextMessageId}@affilova.test>` })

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
    endpoint: `${origin()}/v3/smtp/email`,
    hash: hashAddress,
    messagesFor: (address_: string) => {
      const hash = hashAddress(address_)

      return emails
        .filter((email) => email.toHash === hash)
        .map((email) => ({ subject: email.subject, html: email.html, text: email.text }))
    },
    lastFor: (address_: string) => {
      const hash = hashAddress(address_)
      const last = emails.filter((email) => email.toHash === hash).at(-1)

      return last === undefined ? null : { subject: last.subject, html: last.html, text: last.text }
    },
    countFor: (address_: string) => {
      const hash = hashAddress(address_)

      return emails.filter((email) => email.toHash === hash).length
    },
    failNext: (on: boolean) => {
      failNext = on
    },
    failAll: (on: boolean) => {
      failAll = on
    },
    subjects: () => emails.map((email) => email.subject),
    reset: () => {
      emails.length = 0
      failNext = false
      failAll = false
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined || error === null ? resolve() : reject(error)))
      }),
  }
}
