import "server-only"

import { logger } from "@/lib/logger"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

// The few facts a notification needs, read in one narrow query each.
//
// This file exists so a producer does not have to hand a whole record to the
// notification layer. A producer that already knows the order number and the
// amount passes those; a producer that only knows an id (a webhook, a job) calls
// one of these, which selects exactly the columns a body can quote and nothing
// else. No email address is ever selected here, because no body may carry one.

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(source: Record<string, unknown> | null, key: string): string | null {
  if (source === null) {
    return null
  }

  const value = source[key]

  return typeof value === "string" && value.trim() !== "" ? value : null
}

function integer(source: Record<string, unknown> | null, key: string): number {
  if (source === null) {
    return 0
  }

  const value = source[key]

  return typeof value === "number" && Number.isInteger(value) ? value : 0
}

export interface OrderFacts {
  orderId: string
  orderNumber: string
  totalKobo: number
  productTitle: string
  vendorId: string
  affiliateId: string | null
  buyerUserId: string | null
}

/** One order, with the four things a notification may say about it. */
export async function readOrderFacts(orderId: string): Promise<OrderFacts | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from("orders")
    .select("id, number, total_kobo, buyer_user_id, order_items(title_snapshot, vendor_id, affiliate_id)")
    .eq("id", orderId)
    .maybeSingle()

  if (error !== null) {
    logger.warn("notification_facts_failed", { subject: "order" })

    return null
  }

  const record = asRecord(data)
  const id = text(record, "id")
  const number = text(record, "number")
  const items = record === null ? null : record.order_items
  const item = Array.isArray(items) ? asRecord(items[0]) : null
  const title = text(item, "title_snapshot")
  const vendorId = text(item, "vendor_id")

  if (record === null || id === null || number === null || title === null || vendorId === null) {
    return null
  }

  return {
    orderId: id,
    orderNumber: number,
    totalKobo: integer(record, "total_kobo"),
    productTitle: title,
    vendorId,
    affiliateId: text(item, "affiliate_id"),
    buyerUserId: text(record, "buyer_user_id"),
  }
}

export interface ProductFacts {
  productId: string
  title: string
  vendorId: string
}

/** One product, with its title and its vendor. */
export async function readProductFacts(productId: string): Promise<ProductFacts | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from("products")
    .select("id, title, vendor_id")
    .eq("id", productId)
    .maybeSingle()

  if (error !== null) {
    logger.warn("notification_facts_failed", { subject: "product" })

    return null
  }

  const record = asRecord(data)
  const id = text(record, "id")
  const title = text(record, "title")
  const vendorId = text(record, "vendor_id")

  return id === null || title === null || vendorId === null
    ? null
    : { productId: id, title, vendorId }
}

export interface ProductFileFacts {
  fileId: string
  productId: string
  productTitle: string
  vendorId: string
}

/** The product a scanned file belongs to. */
export async function readProductFileFacts(fileId: string): Promise<ProductFileFacts | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from("product_files")
    .select("id, product_id, products(title, vendor_id)")
    .eq("id", fileId)
    .maybeSingle()

  if (error !== null) {
    logger.warn("notification_facts_failed", { subject: "file" })

    return null
  }

  const record = asRecord(data)
  const product = asRecord(record?.products ?? null)
  const id = text(record, "id")
  const productId = text(record, "product_id")
  const title = text(product, "title")
  const vendorId = text(product, "vendor_id")

  if (id === null || productId === null || title === null || vendorId === null) {
    return null
  }

  return { fileId: id, productId, productTitle: title, vendorId }
}

/** The order a refund request belongs to. */
export async function readRefundRequestOrderId(requestId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from("refund_requests")
    .select("order_id")
    .eq("id", requestId)
    .maybeSingle()

  if (error !== null) {
    logger.warn("notification_facts_failed", { subject: "refund_request" })

    return null
  }

  return text(asRecord(data), "order_id")
}

export interface WithdrawalFacts {
  withdrawalId: string
  userId: string
  netKobo: number
  reference: string
  status: string
}

/** One withdrawal, by id or by the reference the provider knows. */
export async function readWithdrawalFacts(
  key: { withdrawalId: string } | { reference: string },
): Promise<WithdrawalFacts | null> {
  const query = getSupabaseAdminClient()
    .from("withdrawals")
    .select("id, user_id, net_kobo, reference, status")

  const { data, error } =
    "withdrawalId" in key
      ? await query.eq("id", key.withdrawalId).maybeSingle()
      : await query.eq("reference", key.reference).maybeSingle()

  if (error !== null) {
    logger.warn("notification_facts_failed", { subject: "withdrawal" })

    return null
  }

  const record = asRecord(data)
  const withdrawalId = text(record, "id")
  const userId = text(record, "user_id")
  const reference = text(record, "reference")
  const status = text(record, "status")

  if (record === null || withdrawalId === null || userId === null || reference === null || status === null) {
    return null
  }

  return { withdrawalId, userId, netKobo: integer(record, "net_kobo"), reference, status }
}

/**
 * The active accounts holding any of these roles.
 *
 * A staff notification goes to every person who can act on it, which is the
 * point: a withdrawal waiting for approval should not sit behind one person's
 * holiday. The query returns ids only, because an id is all a notification needs
 * and an address is something no notification may hold.
 */
export async function readRoleUserIds(roles: readonly string[]): Promise<string[]> {
  if (roles.length === 0) {
    return []
  }

  const { data, error } = await getSupabaseAdminClient()
    .from("user_roles")
    .select("user_id, profiles(status)")
    .in("role", [...roles])
    .eq("status", "active")

  if (error !== null) {
    logger.warn("notification_facts_failed", { subject: "roles" })

    return []
  }

  const ids: string[] = []
  const seen = new Set<string>()

  for (const entry of Array.isArray(data) ? data : []) {
    const record = asRecord(entry)
    const userId = text(record, "user_id")
    const profile = asRecord(record?.profiles ?? null)

    if (userId === null || seen.has(userId)) {
      continue
    }

    if (profile !== null && text(profile, "status") !== "active") {
      continue
    }

    seen.add(userId)
    ids.push(userId)
  }

  return ids
}
