import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import { requireValue, type E2eEnv } from "./env"

// Service-role helpers for the end-to-end suite.
//
// These are the things a browser cannot do for itself: create a confirmed user,
// give it a role, make a product live, move the payout clock. Every one of them
// writes through the same tables the app writes through, so the data the tests
// assert on is the data the app would have produced.
//
// Two rules:
//   * a helper returns ids and primitives, never a row with an email in it, so a
//     failure message cannot quote a buyer;
//   * nothing here reads or writes a real environment. The key comes from
//     .env.e2e, which holds only fake values.

export type Admin = SupabaseClient

// The address and key each client was built with, so a failure can say which
// stack it could not reach. A WeakMap, not a field: nothing is added to the
// client itself.
const configByClient = new WeakMap<Admin, { url: string; key: string }>()

export function adminClient(env: E2eEnv): Admin {
  const url = requireValue(env, "NEXT_PUBLIC_SUPABASE_URL")
  const key = requireValue(env, "SUPABASE_SERVICE_ROLE_KEY")
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  configByClient.set(client, { url, key })

  return client
}

/** The stack this client talks to. */
export function stackUrl(admin: Admin): string {
  return configByClient.get(admin)?.url ?? "the configured Supabase URL"
}

/** What to do when the stack is not there. Named once, so every message agrees. */
export function stackHint(admin: Admin): string {
  return (
    `The local Supabase stack at ${stackUrl(admin)} did not answer. Start it with ` +
    "`supabase start` and `supabase db reset --no-seed`, or run `node scripts/e2e/run.mjs`, " +
    "which does both. Docker is required for that stack; see docs/e2e.md."
  )
}

// A failure that is the network, not the app: the stack is down, starting, or
// not the one this run was configured for.
const TRANSPORT_FAILURE =
  /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE|socket hang up|network|aborted|Failed to fetch|Connection refused|<!DOCTYPE/i

function readMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message.trim()
  }

  if (typeof error === "object" && error !== null) {
    const message: unknown = (error as { message?: unknown }).message

    if (typeof message === "string" && message.trim() !== "") {
      return message.trim()
    }
  }

  return "unexpected error"
}

/**
 * One sentence naming what was being done, what answered, and — when the answer
 * was the network — exactly what has to be started for it to work.
 *
 * The reason a helper exists rather than a bare `throw error.message`: nine
 * scenarios used to fail in setup with "fetch failed", which says nothing about
 * the missing database. This says what is missing.
 */
export function failure(admin: Admin, operation: string, error: unknown): Error {
  const message = readMessage(error)
  const hint = TRANSPORT_FAILURE.test(message) ? ` ${stackHint(admin)}` : ""

  return new Error(`${operation}: ${message}.${hint}`)
}

/** A Supabase answer that carries an error, or nothing. */
interface MaybeError {
  message?: string
  code?: string
  details?: string
  hint?: string
}

/** Turn the error a Supabase call returns into something throwable. */
function asThrown(error: MaybeError | null | undefined): unknown {
  if (error === null || error === undefined) {
    return undefined
  }

  return new Error(error.message ?? error.code ?? "the database refused the call")
}

/** Sleep, for the retries below. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Run something that talks to the stack, retrying a transport failure.
 *
 * The app and the stack come up before Playwright starts, but a container that
 * has answered one health check can still refuse the next connection for a
 * moment. Two retries turn that into a slower test rather than a red one. An
 * answer from the database is never retried: it is a real answer.
 */
async function withStack<T>(admin: Admin, operation: string, run: () => Promise<T>): Promise<T> {
  let last: unknown

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await run()
    } catch (error) {
      const message = readMessage(error)

      if (!TRANSPORT_FAILURE.test(message)) {
        throw failure(admin, operation, error)
      }

      last = error

      if (attempt < 2) {
        await wait(250 * (attempt + 1))
      }
    }
  }

  throw failure(admin, operation, last)
}

/**
 * Prove the stack answers before a scenario spends a minute finding out.
 *
 * Two endpoints, because they fail for different reasons: GoTrue (Auth) has to
 * be up for a session, and PostgREST has to be up for every table read. Both are
 * part of `supabase start`.
 */
export async function requireStack(admin: Admin): Promise<void> {
  const base = stackUrl(admin)

  for (const [name, path] of [
    ["Auth", "/auth/v1/health"],
    ["the REST API", "/rest/v1/"],
  ] as const) {
    let response: Response

    try {
      response = await fetch(`${base}${path}`, {
        headers: { apikey: configByClient.get(admin)?.key ?? "" },
      })
    } catch (error) {
      throw failure(admin, `${name} at ${base}${path} could not be reached`, error)
    }

    if (!response.ok) {
      throw new Error(
        `${name} at ${base}${path} answered ${response.status}. ${stackHint(admin)}`,
      )
    }
  }
}

/** A role the app knows. */
export type Role = "customer" | "affiliate" | "vendor" | "support" | "moderator" | "finance" | "admin"

export interface CreatedUser {
  id: string
  email: string
  password: string
}

/**
 * A confirmed user, created through the Auth admin API.
 *
 * Confirmed on purpose: an unconfirmed user cannot sign in, and every scenario
 * that needs a session would otherwise fail at the first step for the wrong
 * reason.
 */
export async function createUser(
  admin: Admin,
  input: { email: string; password: string; name?: string },
): Promise<CreatedUser> {
  return withStack(admin, "could not create a test user", async () => {
    const { data, error } = await admin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: input.name === undefined ? {} : { full_name: input.name },
    })

    if (error !== null) {
      throw asThrown(error)
    }

    if (data.user === null) {
      throw new Error("the Auth admin API created no user")
    }

    return { id: data.user.id, email: input.email, password: input.password }
  })
}

/** Give a user a role, through the same insert the app uses. */
export async function assignRole(admin: Admin, userId: string, role: Role): Promise<void> {
  const { error } = await admin.from("user_roles").insert({ user_id: userId, role })

  if (error !== null) {
    throw failure(admin, `could not assign the ${role} role`, error)
  }
}

/** A vendor profile for a user. */
export async function createVendor(
  admin: Admin,
  input: { userId: string; businessName: string; slug: string; supportEmail: string },
): Promise<void> {
  const { error } = await admin.from("vendor_profiles").insert({
    user_id: input.userId,
    business_name: input.businessName,
    slug: input.slug,
    support_email: input.supportEmail,
    status: "active",
  })

  if (error !== null) {
    throw failure(admin, `could not create a vendor`, error)
  }
}

/** An affiliate profile for a user. */
export async function createAffiliate(
  admin: Admin,
  input: { userId: string; username: string },
): Promise<void> {
  const { error } = await admin.from("affiliate_profiles").insert({
    user_id: input.userId,
    username: input.username,
    status: "active",
  })

  if (error !== null) {
    throw failure(admin, `could not create an affiliate`, error)
  }
}

export interface ProductInput {
  vendorUserId: string
  title: string
  slug: string
  priceKobo: number
  commissionBps: number
  approval?: "open" | "approval" | "closed"
  /** The file the buyer downloads. One clean file is enough for the loop. */
  fileName?: string
}

/**
 * A live product with one clean file, which is what a buyer can actually pay for.
 *
 * Inserted directly, mirroring what create_product_draft plus product_transition
 * produce. A draft, or a product whose file is not clean, cannot be bought, so a
 * fixture that skipped the file would fail for the wrong reason.
 */
export async function createLiveProduct(
  admin: Admin,
  input: ProductInput,
): Promise<{ productId: string; fileId: string }> {
  const productId = crypto.randomUUID()
  const fileId = crypto.randomUUID()

  const { error: productError } = await admin.from("products").insert({
    id: productId,
    vendor_id: input.vendorUserId,
    category_id: 1,
    title: input.title,
    slug: input.slug,
    short_description: `${input.title} for the money loop.`,
    description: "Body.",
    price_kobo: input.priceKobo,
    commission_bps: input.commissionBps,
    affiliate_approval: input.approval ?? "open",
    refund_window_hours: 48,
    max_downloads: 3,
    status: "live",
  })

  if (productError !== null) {
    throw failure(admin, `could not create a product`, productError)
  }

  const { error: fileError } = await admin.from("product_files").insert({
    id: fileId,
    product_id: productId,
    storage_key: `products/${productId}/${fileId}/${input.fileName ?? "file.pdf"}`,
    original_name: input.fileName ?? "file.pdf",
    content_type: "application/pdf",
    size_bytes: 1024,
    status: "uploaded",
    scan_status: "clean",
  })

  if (fileError !== null) {
    throw failure(admin, `could not create a product file`, fileError)
  }

  return { productId, fileId }
}

/**
 * A tracked affiliate link, with the 8-character code the route expects.
 *
 * The alphabet excludes i, l, o, 0 and 1, so a random code from it always passes
 * the table's check constraint.
 */
export async function createAffiliateLink(
  admin: Admin,
  input: { affiliateUserId: string; productId: string; code: string },
): Promise<{ linkId: string; code: string }> {
  const linkId = crypto.randomUUID()

  const { error } = await admin.from("affiliate_links").insert({
    id: linkId,
    affiliate_id: input.affiliateUserId,
    product_id: input.productId,
    code: input.code,
    status: "active",
  })

  if (error !== null) {
    throw failure(admin, `could not create an affiliate link`, error)
  }

  return { linkId, code: input.code }
}

/** An active payout account, old enough to withdraw from. */
export async function createPayoutAccount(
  admin: Admin,
  input: { userId: string; accountName: string; last4: string; recipientCode: string },
): Promise<void> {
  const { error } = await admin.from("payout_accounts").insert({
    user_id: input.userId,
    bank_name: "Fake Bank",
    bank_code: "999",
    account_name: input.accountName,
    account_last4: input.last4,
    recipient_code: input.recipientCode,
    status: "active",
    created_at: new Date(Date.now() - 30 * 86_400_000).toISOString(),
  })

  if (error !== null) {
    throw failure(admin, `could not create a payout account`, error)
  }
}

/**
 * Move the payout clock, which is the app's own time-travel.
 *
 * This is the only honest way to make a commission hold expire: the ledger is
 * append-only, so available_at cannot be edited, and payout_now() is the single
 * clock every payout decision reads.
 */
export async function setPayoutClock(admin: Admin, iso: string): Promise<void> {
  const { error } = await admin
    .from("settings")
    .upsert({ key: "payout_clock_override_iso", value: iso }, { onConflict: "key" })

  if (error !== null) {
    throw failure(admin, `could not move the payout clock`, error)
  }
}

/** One setting, by key. */
export async function setSetting(admin: Admin, key: string, value: unknown): Promise<void> {
  const { error } = await admin.from("settings").upsert({ key, value }, { onConflict: "key" })

  if (error !== null) {
    throw failure(admin, `could not set ${key}`, error)
  }
}

export interface OrderRow {
  id: string
  status: string
  totalKobo: number
  number: string
  paystackReference: string | null
  paidAt: string | null
}

/** The order for a reference, without any buyer detail. */
export async function findOrderByReference(
  admin: Admin,
  reference: string,
): Promise<OrderRow | null> {
  const { data, error } = await admin
    .from("orders")
    .select("id, status, total_kobo, number, paystack_reference, paid_at")
    .eq("paystack_reference", reference)
    .maybeSingle()

  if (error !== null) {
    throw failure(admin, `could not read the order`, error)
  }

  if (data === null) {
    return null
  }

  const row = data as {
    id: string
    status: string
    total_kobo: number
    number: string
    paystack_reference: string | null
    paid_at: string | null
  }

  return {
    id: row.id,
    status: row.status,
    totalKobo: row.total_kobo,
    number: row.number,
    paystackReference: row.paystack_reference,
    paidAt: row.paid_at,
  }
}

export interface LedgerRow {
  txnId: string
  kind: string
  accountId: number
  partyId: string | null
  debitKobo: number
  creditKobo: number
  availableAt: string | null
}

/** Every ledger entry of every transaction that references this order. */
export async function ledgerForOrder(admin: Admin, orderId: string): Promise<LedgerRow[]> {
  const { data: txns, error: txnError } = await admin
    .from("ledger_transactions")
    .select("id, kind")
    .eq("ref_type", "order")
    .eq("ref_id", orderId)

  if (txnError !== null) {
    throw failure(admin, `could not read the ledger transactions`, txnError)
  }

  const rows = (txns ?? []) as { id: string; kind: string }[]

  if (rows.length === 0) {
    return []
  }

  const kindById = new Map(rows.map((row) => [row.id, row.kind]))

  const { data, error } = await admin
    .from("ledger_entries")
    .select("txn_id, account_id, party_id, debit_kobo, credit_kobo, available_at")
    .in("txn_id", rows.map((row) => row.id))

  if (error !== null) {
    throw failure(admin, `could not read the ledger entries`, error)
  }

  return (data as {
    txn_id: string
    account_id: number
    party_id: string | null
    debit_kobo: number
    credit_kobo: number
    available_at: string | null
  }[]).map((row) => ({
    txnId: row.txn_id,
    kind: kindById.get(row.txn_id) ?? "unknown",
    accountId: row.account_id,
    partyId: row.party_id,
    debitKobo: row.debit_kobo,
    creditKobo: row.credit_kobo,
    availableAt: row.available_at,
  }))
}

/** The order for a reference, or a failure naming the reference. */
export async function requireOrder(admin: Admin, reference: string): Promise<OrderRow> {
  const row = await findOrderByReference(admin, reference)

  if (row === null) {
    throw new Error(`no order for reference ${reference}`)
  }

  return row
}

/**
 * How many entitlements an order produced that are still usable.
 *
 * A refund does not delete the entitlement: process_refund sets revoked_at and
 * revoked_reason = 'refund', because the row is the record of what the buyer was
 * once granted (supabase/migrations/20261116000200_commerce_core.sql). The count
 * that matters to a buyer is the usable one, so a revoked row is not counted.
 */
export async function entitlementCount(admin: Admin, orderId: string): Promise<number> {
  const { data: items, error: itemsError } = await admin
    .from("order_items")
    .select("id")
    .eq("order_id", orderId)

  if (itemsError !== null) {
    throw failure(admin, `could not read the order items`, itemsError)
  }

  const ids = (items as { id: string }[]).map((item) => item.id)

  if (ids.length === 0) {
    return 0
  }

  const { count, error } = await admin
    .from("entitlements")
    .select("id", { count: "exact", head: true })
    .in("order_item_id", ids)
    .is("revoked_at", null)

  if (error !== null) {
    throw failure(admin, `could not count the entitlements`, error)
  }

  return count ?? 0
}

/** The withdrawable balance for a party, as the app computes it. */
export async function availableKobo(admin: Admin, userId: string): Promise<number> {
  const { data, error } = await admin.rpc("payout_available_by_account", { p_user: userId })

  if (error !== null) {
    throw failure(admin, `could not read the available balance`, error)
  }

  const rows = data as { available_kobo: number }[] | null

  return (rows ?? []).reduce((total, row) => total + row.available_kobo, 0)
}

/** Delete a user and everything a cascade takes with it, for a clean re-run. */
export async function deleteUser(admin: Admin, userId: string): Promise<void> {
  await admin.auth.admin.deleteUser(userId)
}

/**
 * A unique suffix for a scenario's data, so two scenarios never collide even
 * when they run in parallel.
 */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export interface CreatedOrder {
  orderId: string
  totalKobo: number
  number: string
}

/**
 * Create an order through the real function, without the browser form.
 *
 * This is the same create_order the checkout server action calls. It exists so a
 * scenario that is about the webhook, the ledger or a refund does not have to
 * depend on the checkout form, which is blocked by Turnstile in a local run.
 */
export async function createOrder(
  admin: Admin,
  input: {
    buyerUserId: string | null
    email: string
    name: string
    productId: string
    affiliateUserId?: string
    clickId?: string
    reference: string
  },
): Promise<CreatedOrder> {
  const { data, error } = await admin.rpc("create_order", {
    p_buyer_user: input.buyerUserId,
    p_email: input.email,
    p_name: input.name,
    p_product: input.productId,
    p_affiliate: input.affiliateUserId ?? null,
    p_click: input.clickId ?? null,
    p_ip_hash: "e2e-ip-hash",
    p_reference: input.reference,
  })

  if (error !== null) {
    throw failure(admin, `could not create an order`, error)
  }

  const result = data as { order_id: string; total_kobo: number; number: string } | null

  if (result === null) {
    throw new Error("create_order returned nothing")
  }

  return { orderId: result.order_id, totalKobo: result.total_kobo, number: result.number }
}

/**
 * Empty the rate-limit counters.
 *
 * Every scenario here talks to one app on one address, so the sign-in limit —
 * ten attempts per ten minutes per address — would otherwise be spent by the
 * eleventh scenario rather than by a person guessing passwords. Clearing the
 * table before a scenario starts keeps the scenarios independent; the rate-limit
 * scenario makes its own attempts without clearing between them, so the limit it
 * proves is the real one.
 *
 * This is test data, not app state: the table holds opaque hashes and nothing
 * else (see lib/rate-limit.ts).
 */
export async function clearRateLimits(admin: Admin): Promise<void> {
  const { error } = await admin.from("rate_limits").delete().neq("key", "")

  if (error !== null) {
    throw failure(admin, "could not clear the rate-limit counters", error)
  }
}

export interface ClaimResult {
  ok: boolean
  /** The refusal code the database answered with, when it refused. */
  code: string | null
}

/**
 * Claim one file of one purchase, through claim_download.
 *
 * This is the function the app calls when a buyer presses download, minus the
 * five minute signed URL at the end: signing needs a storage account this suite
 * deliberately does not have. The counter, the limit, the entitlement check and
 * the refund all live in this call, which is the part worth proving.
 */
export async function claimDownload(
  admin: Admin,
  input: { entitlementId: string; buyerUserId: string },
): Promise<ClaimResult> {
  const { error } = await admin.rpc("claim_download", {
    p_entitlement: input.entitlementId,
    p_buyer_user: input.buyerUserId,
    p_buyer_email: null,
    p_ip_hash: "e2e-ip-hash",
  })

  if (error === null) {
    return { ok: true, code: null }
  }

  return { ok: false, code: error.message }
}

/** The entitlement ids an order produced, oldest first. */
export async function entitlementsForOrder(admin: Admin, orderId: string): Promise<string[]> {
  const { data: items, error: itemsError } = await admin
    .from("order_items")
    .select("id")
    .eq("order_id", orderId)

  if (itemsError !== null) {
    throw failure(admin, "could not read the order items", itemsError)
  }

  const ids = (items as { id: string }[]).map((item) => item.id)

  if (ids.length === 0) {
    return []
  }

  const { data, error } = await admin.from("entitlements").select("id").in("order_item_id", ids)

  if (error !== null) {
    throw failure(admin, "could not read the entitlements", error)
  }

  return (data as { id: string }[]).map((row) => row.id)
}

/** How many downloads have been counted against one entitlement. */
export async function downloadCount(admin: Admin, entitlementId: string): Promise<number> {
  const { data, error } = await admin
    .from("entitlements")
    .select("downloads_used")
    .eq("id", entitlementId)
    .maybeSingle()

  if (error !== null) {
    throw failure(admin, "could not read the download counter", error)
  }

  if (data === null) {
    throw new Error("no entitlement for that id")
  }

  return (data as { downloads_used: number }).downloads_used
}

/** How many rows the download log holds for one entitlement. */
export async function downloadLogCount(admin: Admin, entitlementId: string): Promise<number> {
  const { count, error } = await admin
    .from("download_log")
    .select("id", { count: "exact", head: true })
    .eq("entitlement_id", entitlementId)

  if (error !== null) {
    throw failure(admin, "could not count the download log", error)
  }

  return count ?? 0
}

/** Whether the entitlement an order produced has been revoked, and why. */
export async function entitlementRevocation(
  admin: Admin,
  entitlementId: string,
): Promise<{ revokedAt: string | null; reason: string | null }> {
  const { data, error } = await admin
    .from("entitlements")
    .select("revoked_at, revoked_reason")
    .eq("id", entitlementId)
    .maybeSingle()

  if (error !== null) {
    throw failure(admin, "could not read the entitlement", error)
  }

  if (data === null) {
    throw new Error("no entitlement for that id")
  }

  const row = data as { revoked_at: string | null; revoked_reason: string | null }

  return { revokedAt: row.revoked_at, reason: row.revoked_reason }
}
