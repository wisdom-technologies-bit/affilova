import "server-only"

import { getSupabaseAdminClient } from "@/lib/supabase/admin"

import {
  parseDailySeries,
  parseDeadlineTargets,
  parseDisputeDetail,
  parseDisputeQueue,
  parseEvidenceFacts,
  parseReconciliationItemPage,
  parseReconciliationOverview,
  parseDisputePage,
  parseLedgerPage,
  parseOrderDetail,
  parseOrderPage,
  parseOverview,
  parseReconciliationPage,
  parseRefundPage,
  parseTrialBalance,
  parseVatDetail,
  parseVatExportRows,
  parseVatPeriods,
  parseVatReminderTarget,
  type DailyPoint,
  type DisputeDeadlineTarget,
  type DisputeDetail,
  type DisputeQueue,
  type DisputeQueueRow,
  type EvidenceFacts,
  type LedgerPage,
  type OrderDetail,
  type OrderRow,
  type Overview,
  type Page,
  type ReconciliationItemRow,
  type ReconciliationOverview,
  type ReconciliationRun,
  type RefundQueueRow,
  type TrialBalance,
  type VatExportRow,
  type VatPeriod,
  type VatPeriodDetail,
  type VatReminderTarget,
  toBigInt,
} from "./screen-types"

// Typed wrappers around the admin finance SQL functions.
//
// The same three rules as lib/commerce/db.ts: call the function with named
// arguments, refuse an answer that is not the documented shape, and turn a
// PostgrestError into the short code the SQL raised. Money crosses this layer as
// bigint through the parsers in screen-types, never as a float.

export class FinanceRpcError extends Error {
  /** The short code the SQL raised, e.g. forbidden or bad_state. */
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = "FinanceRpcError"
    this.code = code
  }
}

function rpcError(name: string, error: { message?: unknown } | null): FinanceRpcError | Error {
  const message = typeof error?.message === "string" ? error.message.trim() : ""

  if (message !== "" && /^[a-z0-9_]{3,60}$/.test(message)) {
    return new FinanceRpcError(message)
  }

  return new Error(`finance_rpc_failed:${name}`)
}

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await getSupabaseAdminClient().rpc(name, args)

  if (error !== null) {
    throw rpcError(name, error)
  }

  return data
}

export async function adminOverview(
  actor: string,
  from: string,
  to: string,
): Promise<Overview> {
  return parseOverview(await call("admin_overview", { p_actor: actor, p_from: from, p_to: to }))
}

export async function adminDailySeries(actor: string, from: string, to: string): Promise<DailyPoint[]> {
  return parseDailySeries(await call("admin_daily_series", { p_actor: actor, p_from: from, p_to: to }))
}

export async function adminOrders(
  actor: string,
  query: {
    q: string | null
    status: string | null
    from: string | null
    to: string | null
    limit: number
    cursor: unknown
  },
): Promise<Page<OrderRow>> {
  return parseOrderPage(
    await call("admin_orders_list", {
      p_actor: actor,
      p_q: query.q,
      p_status: query.status,
      p_from: query.from,
      p_to: query.to,
      p_limit: query.limit,
      p_cursor: query.cursor,
    }),
  )
}

export async function adminOrderDetail(actor: string, orderId: string): Promise<OrderDetail | null> {
  return parseOrderDetail(await call("admin_order_detail", { p_actor: actor, p_order: orderId }))
}

export async function adminRefunds(
  actor: string,
  query: { status: string | null; limit: number; cursor: unknown },
): Promise<Page<RefundQueueRow>> {
  return parseRefundPage(
    await call("admin_refunds_list", {
      p_actor: actor,
      p_status: query.status,
      p_limit: query.limit,
      p_cursor: query.cursor,
    }),
  )
}

export async function adminDisputes(
  actor: string,
  query: { status: string | null; limit: number; cursor: unknown },
): Promise<Page<DisputeQueueRow>> {
  return parseDisputePage(
    await call("admin_disputes_list", {
      p_actor: actor,
      p_status: query.status,
      p_limit: query.limit,
      p_cursor: query.cursor,
    }),
  )
}

export async function adminLedger(
  actor: string,
  query: { account: string | null; from: string | null; to: string | null; limit: number; cursor: unknown },
): Promise<LedgerPage> {
  return parseLedgerPage(
    await call("admin_ledger_list", {
      p_actor: actor,
      p_account: query.account,
      p_from: query.from,
      p_to: query.to,
      p_limit: query.limit,
      p_cursor: query.cursor,
    }),
  )
}

export async function adminTrialBalance(actor: string, asOf: string | null): Promise<TrialBalance> {
  return parseTrialBalance(await call("admin_trial_balance", { p_actor: actor, p_as_of: asOf }))
}

export async function adminReconciliationRuns(actor: string, limit: number): Promise<Page<ReconciliationRun>> {
  return parseReconciliationPage(await call("admin_reconciliation_list", { p_actor: actor, p_limit: limit }))
}

export async function vatPeriods(actor: string, year: number): Promise<VatPeriod[]> {
  return parseVatPeriods(await call("vat_periods_list", { p_actor: actor, p_year: year }))
}

export async function vatPeriodDetail(
  actor: string,
  period: string,
  query: { limit: number; cursor: unknown },
): Promise<VatPeriodDetail> {
  return parseVatDetail(
    await call("vat_period_detail", {
      p_actor: actor,
      p_period: period,
      p_limit: query.limit,
      p_cursor: query.cursor,
    }),
  )
}

export async function vatExportRows(actor: string, period: string): Promise<VatExportRow[]> {
  return parseVatExportRows(await call("vat_export_rows", { p_actor: actor, p_period: period }))
}

export async function retryRefundSubmission(
  actor: string,
  requestId: string,
): Promise<{ enqueue: boolean; orderReference: string | null }> {
  const data = await call("retry_refund_submission", { p_actor: actor, p_request: requestId })
  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return {
    enqueue: row.enqueue === true,
    orderReference: typeof row.order_reference === "string" ? row.order_reference : null,
  }
}

/** The service-role-only reminder lookup. No actor: the cron is the caller. */
export async function vatReminderTargets(today: string): Promise<VatReminderTarget | null> {
  return parseVatReminderTarget(await call("vat_reminder_targets", { p_today: today }))
}

/** The service-role-only reconciliation writer. No actor: the cron is the caller. */
export async function recordReconciliationRun(
  providerBalanceKobo: bigint,
): Promise<{ diffKobo: bigint }> {
  const data = await call("record_reconciliation_run", { p_provider_balance_kobo: providerBalanceKobo.toString() })
  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}
  const raw = row.diff_kobo

  return { diffKobo: typeof raw === "string" ? BigInt(raw) : BigInt(typeof raw === "number" ? Math.trunc(raw) : 0) }
}

// ---------------------------------------------------------------------------
// Disputes: the deadline queue, the detail, the evidence
// ---------------------------------------------------------------------------

export async function adminDisputeQueue(
  actor: string,
  query: { filter: string; limit: number; cursor: unknown },
): Promise<DisputeQueue> {
  return parseDisputeQueue(
    await call("admin_dispute_queue", {
      p_actor: actor,
      p_filter: query.filter,
      p_limit: query.limit,
      p_cursor: query.cursor,
    }),
  )
}

export async function adminDisputeDetail(actor: string, disputeId: string): Promise<DisputeDetail | null> {
  return parseDisputeDetail(await call("admin_dispute_detail", { p_actor: actor, p_dispute: disputeId }))
}

export async function disputeEvidenceFacts(actor: string, disputeId: string): Promise<EvidenceFacts | null> {
  return parseEvidenceFacts(await call("dispute_evidence_facts", { p_actor: actor, p_dispute: disputeId }))
}

export async function addDisputeEvidence(input: {
  actor: string
  disputeId: string
  kind: "note" | "file" | "summary"
  body: string | null
  storageKey?: string | null
  contentType?: string | null
  sizeBytes?: bigint | null
  contentHash?: string | null
  /** The name the person's file had. Required for a file, refused without one. */
  originalName?: string | null
  /** The id the storage key was built from. Omitted, the table mints one. */
  evidenceId?: string | null
}): Promise<{ id: string; scanStatus: string; status: string; items: number }> {
  const data = await call("add_dispute_evidence", {
    p_actor: input.actor,
    p_dispute: input.disputeId,
    p_kind: input.kind,
    p_body: input.body,
    p_storage_key: input.storageKey ?? null,
    p_content_type: input.contentType ?? null,
    p_size_bytes: input.sizeBytes === undefined || input.sizeBytes === null ? null : input.sizeBytes.toString(),
    p_content_hash: input.contentHash ?? null,
    p_original_name: input.originalName ?? null,
    p_id: input.evidenceId ?? null,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return {
    id: typeof row.id === "string" ? row.id : "",
    scanStatus: typeof row.scan_status === "string" ? row.scan_status : "clean",
    status: typeof row.status === "string" ? row.status : "uploaded",
    items: typeof row.items === "number" ? row.items : 0,
  }
}

/** The bytes are in the bucket and have been read: the reservation becomes an item. */
export async function confirmDisputeEvidenceUpload(
  actor: string,
  evidenceId: string,
  actualSize: number,
): Promise<{ status: string; scanStatus: string; changed: boolean }> {
  const data = await call("confirm_dispute_evidence_upload", {
    p_actor: actor,
    p_evidence: evidenceId,
    p_actual_size: Math.trunc(actualSize),
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return {
    status: typeof row.status === "string" ? row.status : "uploaded",
    scanStatus: typeof row.scan_status === "string" ? row.scan_status : "not_scanned",
    changed: row.changed === true,
  }
}

/** Drop a reservation whose bytes never arrived; returns the key to delete. */
export async function purgeDisputeEvidenceUpload(
  actor: string,
  evidenceId: string,
): Promise<{ storageKey: string | null; items: number }> {
  const data = await call("purge_dispute_evidence_upload", {
    p_actor: actor,
    p_evidence: evidenceId,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return {
    storageKey: typeof row.storage_key === "string" ? row.storage_key : null,
    items: typeof row.items === "number" ? row.items : 0,
  }
}

/** A person asks for a scan that never came back. */
export async function retryDisputeEvidenceScan(
  actor: string,
  evidenceId: string,
): Promise<{ status: string }> {
  const data = await call("retry_dispute_evidence_scan", {
    p_actor: actor,
    p_evidence: evidenceId,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return { status: typeof row.status === "string" ? row.status : "not_scanned" }
}

export type EvidenceUploadTarget = {
  id: string
  status: string
  scanStatus: string
  storageKey: string
  contentType: string | null
  sizeBytes: bigint | null
}

/** The reservation a confirmation reads: its key, its type and its size. */
export async function disputeEvidenceUploadTarget(
  actor: string,
  evidenceId: string,
): Promise<EvidenceUploadTarget | null> {
  const data = await call("dispute_evidence_upload_target", {
    p_actor: actor,
    p_evidence: evidenceId,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}
  const id = typeof row.id === "string" ? row.id : ""
  const storageKey = typeof row.storage_key === "string" ? row.storage_key : ""

  if (id === "" || storageKey === "") {
    return null
  }

  return {
    id,
    status: typeof row.status === "string" ? row.status : "pending",
    scanStatus: typeof row.scan_status === "string" ? row.scan_status : "not_scanned",
    storageKey,
    contentType: typeof row.content_type === "string" ? row.content_type : null,
    sizeBytes: row.size_bytes === null || row.size_bytes === undefined ? null : toBigInt(row.size_bytes),
  }
}

export type EvidenceDownloadTarget = {
  storageKey: string
  originalName: string | null
  contentType: string | null
  sizeBytes: bigint | null
  disputeId: string
  orderId: string
}

/**
 * The one read a signed download is built from. The role and the clean gate are
 * checked in SQL, so an action that forgot to check them still gets nothing.
 */
export async function disputeEvidenceDownloadTarget(
  actor: string,
  evidenceId: string,
): Promise<EvidenceDownloadTarget | null> {
  const data = await call("dispute_evidence_download", {
    p_actor: actor,
    p_evidence: evidenceId,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}
  const storageKey = typeof row.storage_key === "string" ? row.storage_key : ""

  if (storageKey === "") {
    return null
  }

  return {
    storageKey,
    originalName: typeof row.original_name === "string" ? row.original_name : null,
    contentType: typeof row.content_type === "string" ? row.content_type : null,
    sizeBytes: row.size_bytes === null || row.size_bytes === undefined ? null : toBigInt(row.size_bytes),
    disputeId: typeof row.dispute_id === "string" ? row.dispute_id : "",
    orderId: typeof row.order_id === "string" ? row.order_id : "",
  }
}

export async function removeDisputeEvidence(
  actor: string,
  evidenceId: string,
): Promise<{ storageKey: string | null; items: number }> {
  const data = await call("remove_dispute_evidence", { p_actor: actor, p_evidence: evidenceId })
  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return {
    storageKey: typeof row.storage_key === "string" ? row.storage_key : null,
    items: typeof row.items === "number" ? row.items : 0,
  }
}

export async function setDisputeEvidenceStatus(
  actor: string,
  disputeId: string,
  status: "drafting" | "submitted" | "not_required",
): Promise<{ status: string; submittedAt: string | null; changed: boolean }> {
  const data = await call("set_dispute_evidence_status", {
    p_actor: actor,
    p_dispute: disputeId,
    p_status: status,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return {
    status: typeof row.status === "string" ? row.status : status,
    submittedAt: typeof row.evidence_submitted_at === "string" ? row.evidence_submitted_at : null,
    changed: row.changed === true,
  }
}

/** The service-role-only deadline lookup. No actor: the cron is the caller. */
export async function disputeDeadlineTargets(): Promise<DisputeDeadlineTarget[]> {
  return parseDeadlineTargets(await call("dispute_deadline_targets", {}))
}

// ---------------------------------------------------------------------------
// Reconciliation: the items and the overview
// ---------------------------------------------------------------------------

export async function adminReconciliationItems(
  actor: string,
  query: { status: string | null; kind: string | null; limit: number; cursor: unknown },
): Promise<Page<ReconciliationItemRow>> {
  return parseReconciliationItemPage(
    await call("admin_reconciliation_items", {
      p_actor: actor,
      p_status: query.status,
      p_kind: query.kind,
      p_limit: query.limit,
      p_cursor: query.cursor,
    }),
  )
}

export async function adminReconciliationOverview(
  actor: string,
  limit: number,
): Promise<ReconciliationOverview> {
  return parseReconciliationOverview(await call("admin_reconciliation_overview", { p_actor: actor, p_limit: limit }))
}

export async function resolveReconciliationItem(
  actor: string,
  itemId: bigint,
  note: string,
): Promise<{ status: string }> {
  const data = await call("resolve_reconciliation_item", {
    p_actor: actor,
    p_item: itemId.toString(),
    p_note: note,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return { status: typeof row.status === "string" ? row.status : "resolved" }
}

/** Our paid orders for one Lagos day, as the classifier needs them. */
export async function reconciliationOrders(day: string): Promise<
  { reference: string; status: string; amountKobo: bigint; currency: string; paidAt: string | null }[]
> {
  const from = new Date(`${day}T00:00:00+01:00`)
  const to = new Date(from.getTime() + 24 * 60 * 60 * 1000)

  const { data, error } = await getSupabaseAdminClient()
    .from("orders")
    .select("paystack_reference, status, total_kobo, currency, paid_at")
    .gte("paid_at", from.toISOString())
    .lt("paid_at", to.toISOString())

  if (error !== null) {
    throw new Error("reconciliation_orders_failed")
  }

  const rows: { reference: string; status: string; amountKobo: bigint; currency: string; paidAt: string | null }[] = []

  for (const raw of (data ?? []) as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue

    const row = raw as Record<string, unknown>

    if (typeof row.paystack_reference !== "string") continue

    rows.push({
      reference: row.paystack_reference,
      status: typeof row.status === "string" ? row.status : "",
      amountKobo: typeof row.total_kobo === "string" ? BigInt(row.total_kobo) : BigInt(0),
      currency: typeof row.currency === "string" ? row.currency : "NGN",
      paidAt: typeof row.paid_at === "string" ? row.paid_at : null,
    })
  }

  return rows
}

/** The refunds we recorded that day, keyed by the reference we sent Paystack. */
export async function reconciliationRefunds(
  day: string,
): Promise<{ reference: string; orderReference: string; amountKobo: bigint }[]> {
  const from = new Date(`${day}T00:00:00+01:00`)
  const to = new Date(from.getTime() + 24 * 60 * 60 * 1000)

  const { data, error } = await getSupabaseAdminClient()
    .from("refund_requests")
    .select("provider_reference, orders(paystack_reference, total_kobo)")
    .not("provider_reference", "is", null)
    .gte("created_at", from.toISOString())
    .lt("created_at", to.toISOString())

  if (error !== null) {
    throw new Error("reconciliation_refunds_failed")
  }

  const rows: { reference: string; orderReference: string; amountKobo: bigint }[] = []

  for (const raw of (data ?? []) as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue

    const row = raw as Record<string, unknown>
    const order = Array.isArray(row.orders) ? row.orders[0] : row.orders

    if (typeof row.provider_reference !== "string" || typeof order !== "object" || order === null) {
      continue
    }

    const record = order as Record<string, unknown>

    rows.push({
      reference: row.provider_reference,
      orderReference: typeof record.paystack_reference === "string" ? record.paystack_reference : "",
      amountKobo: typeof record.total_kobo === "string" ? BigInt(record.total_kobo) : BigInt(0),
    })
  }

  return rows
}

/** Store the whole run: the balance, the counts and every mismatch, once a day. */
export async function recordDailyReconciliation(input: {
  providerBalanceKobo: bigint
  day: { day: string; transactionsChecked: number; items: readonly { kind: string; reference: string; expectedKobo: bigint; actualKobo: bigint }[] } | null
}): Promise<{ diffKobo: bigint; openItems: number }> {
  const items = (input.day?.items ?? []).map((item) => ({
    kind: item.kind,
    reference: item.reference,
    expected_kobo: item.expectedKobo.toString(),
    actual_kobo: item.actualKobo.toString(),
  }))

  const data = await call("record_daily_reconciliation", {
    p_provider_balance_kobo: input.providerBalanceKobo.toString(),
    p_run_date: input.day?.day ?? new Date().toISOString().slice(0, 10),
    p_transactions_checked: input.day?.transactionsChecked ?? 0,
    p_mismatches_found: input.day?.items.length ?? 0,
    p_items: items,
  })

  const row = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}

  return {
    diffKobo: typeof row.diff_kobo === "string" ? BigInt(row.diff_kobo) : BigInt(0),
    openItems: typeof row.items_open === "number" ? row.items_open : 0,
  }
}
