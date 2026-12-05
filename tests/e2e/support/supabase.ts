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

export function adminClient(env: E2eEnv): Admin {
  return createClient(
    requireValue(env, "NEXT_PUBLIC_SUPABASE_URL"),
    requireValue(env, "SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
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
  const { data, error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: input.name === undefined ? {} : { full_name: input.name },
  })

  if (error !== null || data.user === null) {
    throw new Error(`could not create a test user: ${error?.message ?? "no user returned"}`)
  }

  return { id: data.user.id, email: input.email, password: input.password }
}

/** Give a user a role, through the same insert the app uses. */
export async function assignRole(admin: Admin, userId: string, role: Role): Promise<void> {
  const { error } = await admin.from("user_roles").insert({ user_id: userId, role })

  if (error !== null) {
    throw new Error(`could not assign the ${role} role: ${error.message}`)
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
    throw new Error(`could not create a vendor: ${error.message}`)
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
    throw new Error(`could not create an affiliate: ${error.message}`)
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
    throw new Error(`could not create a product: ${productError.message}`)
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
    throw new Error(`could not create a product file: ${fileError.message}`)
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
    throw new Error(`could not create an affiliate link: ${error.message}`)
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
    throw new Error(`could not create a payout account: ${error.message}`)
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
    throw new Error(`could not move the payout clock: ${error.message}`)
  }
}

/** One setting, by key. */
export async function setSetting(admin: Admin, key: string, value: unknown): Promise<void> {
  const { error } = await admin.from("settings").upsert({ key, value }, { onConflict: "key" })

  if (error !== null) {
    throw new Error(`could not set ${key}: ${error.message}`)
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
    throw new Error(`could not read the order: ${error.message}`)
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
    throw new Error(`could not read the ledger transactions: ${txnError.message}`)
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
    throw new Error(`could not read the ledger entries: ${error.message}`)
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

/** How many entitlements an order produced. */
export async function entitlementCount(admin: Admin, orderId: string): Promise<number> {
  const { data: items, error: itemsError } = await admin
    .from("order_items")
    .select("id")
    .eq("order_id", orderId)

  if (itemsError !== null) {
    throw new Error(`could not read the order items: ${itemsError.message}`)
  }

  const ids = (items as { id: string }[]).map((item) => item.id)

  if (ids.length === 0) {
    return 0
  }

  const { count, error } = await admin
    .from("entitlements")
    .select("id", { count: "exact", head: true })
    .in("order_item_id", ids)

  if (error !== null) {
    throw new Error(`could not count the entitlements: ${error.message}`)
  }

  return count ?? 0
}

/** The withdrawable balance for a party, as the app computes it. */
export async function availableKobo(admin: Admin, userId: string): Promise<number> {
  const { data, error } = await admin.rpc("payout_available_by_account", { p_user: userId })

  if (error !== null) {
    throw new Error(`could not read the available balance: ${error.message}`)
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
    throw new Error(`could not create an order: ${error.message}`)
  }

  const result = data as { order_id: string; total_kobo: number; number: string } | null

  if (result === null) {
    throw new Error("create_order returned nothing")
  }

  return { orderId: result.order_id, totalKobo: result.total_kobo, number: result.number }
}
