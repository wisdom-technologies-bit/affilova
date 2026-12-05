"use server"

import { z } from "zod"

import { catalogErrorMessage, GENERIC_ERROR } from "@/lib/catalog/errors"
import { buildEvidenceSubmission } from "@/lib/disputes/evidence-summary"
import {
  buildEvidenceStorageKey,
  EVIDENCE_MAX_FILE_BYTES,
  evidenceRejectionMessage,
  formatFileSize,
  validateEvidenceFile,
} from "@/lib/disputes/evidence-files"
import { evidenceScanView } from "@/lib/disputes/evidence-scan"
import { enqueueJob } from "@/lib/jobs/queue"
import { logger } from "@/lib/logger"
import { decodeCursor } from "@/lib/pagination/cursor"
import { getFinanceClient } from "@/lib/paystack/finance"
import { PaystackError } from "@/lib/paystack/client"
import { contentMatchesDeclaredType, SNIFF_BYTES } from "@/lib/scanning/content-type"
import { getR2Storage } from "@/lib/storage/r2"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

import * as db from "./db"
import { FinanceRpcError } from "./db"
import { guard, type Result, withinLimit } from "./finance-actions"
import type {
  DisputeDetail,
  DisputeQueue,
  EvidenceFacts,
  Page,
  ReconciliationItemRow,
  ReconciliationOverview,
} from "./screen-types"

// The dispute and reconciliation actions.
//
// Same five steps as every admin finance action, in the same order, using the
// same guard: authenticate, authorise by role, check the second factor, validate
// with Zod, act, audit. The database checks the role again inside every function,
// so a mistake here is refused there too.
//
// Reading a dispute is disputes:manage (admin and finance). Adding evidence is
// the same permission. Deciding a dispute stays in finance-actions.ts and keeps
// its own permission: this file never calls resolve_dispute.

// A "use server" module may only export async functions, so the two small helpers
// the finance actions keep private are repeated here rather than exported from
// there. Same messages, same behaviour.
const RATE_LIMITED = catalogErrorMessage("rate_limited")

function safeError(name: string, error: unknown): string {
  if (error instanceof FinanceRpcError) {
    return catalogErrorMessage(error.code)
  }

  logger.error(`${name}_failed`, { error })

  return GENERIC_ERROR
}

const uuid = z.string().uuid()
const bigId = z.string().regex(/^\d{1,18}$/)

const queueSchema = z.object({
  filter: z.enum(["all", "needs_decision", "due_soon", "overdue"]).optional(),
  cursor: z.string().max(2000).optional(),
  limit: z.number().int().min(1).max(50).optional(),
})

export async function listDisputeQueueAction(input: {
  filter?: string
  cursor?: string
  limit?: number
}): Promise<Result<DisputeQueue>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = queueSchema.safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  const cursor = decodeCursor(parsed.data.cursor)

  if (!cursor.ok) {
    return { ok: false, error: catalogErrorMessage("invalid_cursor") }
  }

  if (!(await withinLimit("dispute_queue", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    return {
      ok: true,
      data: await db.adminDisputeQueue(g.actor, {
        filter: parsed.data.filter ?? "all",
        limit: parsed.data.limit ?? 25,
        cursor: cursor.value,
      }),
    }
  } catch (error) {
    return { ok: false, error: safeError("dispute_queue", error) }
  }
}

export async function getDisputeDetailAction(input: { disputeId: string }): Promise<Result<DisputeDetail>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ disputeId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_detail", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const detail = await db.adminDisputeDetail(g.actor, parsed.data.disputeId)

    if (detail === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    return { ok: true, data: detail }
  } catch (error) {
    return { ok: false, error: safeError("dispute_detail", error) }
  }
}

/** The facts the evidence summary is built from. No address leaves without a reason. */
export async function getDisputeFactsAction(input: { disputeId: string }): Promise<Result<EvidenceFacts>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ disputeId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_facts", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const facts = await db.disputeEvidenceFacts(g.actor, parsed.data.disputeId)

    if (facts === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    return { ok: true, data: facts }
  } catch (error) {
    return { ok: false, error: safeError("dispute_facts", error) }
  }
}

const addSchema = z.object({
  disputeId: uuid,
  kind: z.enum(["note", "summary"]),
  body: z.string().trim().min(1, "Write something before adding it.").max(20000, "Keep it under 20,000 characters."),
})

/**
 * Add a note, or save the generated summary as an item.
 *
 * A file is not added here: it is reserved by startEvidenceUploadAction, its
 * bytes are put straight into the private bucket, and it becomes an item when
 * confirmEvidenceUploadAction has read them.
 */
export async function addDisputeEvidenceAction(input: {
  disputeId: string
  kind: "note" | "summary"
  body: string
}): Promise<Result<{ id: string; items: number }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = addSchema.safeParse(input ?? {})

  if (!parsed.success) {
    const first = parsed.error.issues[0]

    return { ok: false, error: first === undefined ? catalogErrorMessage("invalid_input") : first.message }
  }

  if (!(await withinLimit("dispute_evidence_add", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const added = await db.addDisputeEvidence({
      actor: g.actor,
      disputeId: parsed.data.disputeId,
      kind: parsed.data.kind,
      body: parsed.data.body,
    })

    return { ok: true, data: { id: added.id, items: added.items } }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_add", error) }
  }
}

/** The signed-upload lifetime, the same 900 seconds a product upload uses. */
const EVIDENCE_UPLOAD_TTL_SECONDS = 900

/** The signed-download lifetime. Short on purpose: a link is not a record. */
const EVIDENCE_DOWNLOAD_TTL_SECONDS = 60

const startUploadSchema = z.object({
  disputeId: uuid,
  filename: z.string().trim().min(1, "Choose a file first.").max(200, "That file name is too long."),
  sizeBytes: z
    .number()
    .int()
    .positive("That file is empty.")
    .max(EVIDENCE_MAX_FILE_BYTES, evidenceRejectionMessage("too_large")),
})

export type StartEvidenceUploadResult = {
  evidenceId: string
  uploadUrl: string
  expiresInSeconds: number
  contentType: string
}

/**
 * Step one of an upload: check the file, reserve the item, hand back a signed
 * URL for the private bucket.
 *
 * The reservation is what enforces the caps, under a row lock on the dispute, so
 * the tenth item and the 25th megabyte are refused before a byte is uploaded.
 * The URL is presigned with the same helper, the same expiry and the same
 * content type as a product upload; only the key prefix is different.
 */
export async function startEvidenceUploadAction(input: {
  disputeId: string
  filename: string
  sizeBytes: number
}): Promise<Result<StartEvidenceUploadResult>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = startUploadSchema.safeParse(input ?? {})

  if (!parsed.success) {
    const first = parsed.error.issues[0]

    return { ok: false, error: first === undefined ? catalogErrorMessage("invalid_input") : first.message }
  }

  if (!(await withinLimit("dispute_evidence_upload", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const detail = await db.adminDisputeDetail(g.actor, parsed.data.disputeId)

    if (detail === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    // The screen already refused anything over a cap; this is the same check
    // with the same words, for a caller that skipped the screen.
    const bytesSoFar = detail.evidence.reduce(
      (total, item) => (item.kind === "file" ? total + Number(item.sizeBytes ?? 0) : total),
      0,
    )

    const check = validateEvidenceFile({
      filename: parsed.data.filename,
      sizeBytes: parsed.data.sizeBytes,
      itemsSoFar: detail.evidence.length,
      bytesSoFar,
    })

    if (!check.ok) {
      return { ok: false, error: check.message }
    }

    // The id is minted here so the key and the row can name each other before
    // either exists: the row carries the key, and the key carries the id.
    const evidenceId = crypto.randomUUID()
    const storageKey = buildEvidenceStorageKey(parsed.data.disputeId, evidenceId, check.sanitizedName)

    const reserved = await db.addDisputeEvidence({
      actor: g.actor,
      disputeId: parsed.data.disputeId,
      kind: "file",
      body: null,
      evidenceId,
      storageKey,
      contentType: check.contentType,
      sizeBytes: BigInt(parsed.data.sizeBytes),
      originalName: check.sanitizedName,
    })

    const uploadUrl = await getR2Storage().presignPutUrl({
      key: storageKey,
      contentType: check.contentType,
      sizeBytes: parsed.data.sizeBytes,
      expiresInSeconds: EVIDENCE_UPLOAD_TTL_SECONDS,
    })

    return {
      ok: true,
      data: {
        evidenceId: reserved.id,
        uploadUrl,
        expiresInSeconds: EVIDENCE_UPLOAD_TTL_SECONDS,
        contentType: check.contentType,
      },
    }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_upload", error) }
  }
}

/**
 * Step two: the bytes are in the bucket. Read their real size and their first
 * kilobytes, and only then let the item exist.
 *
 * A file whose bytes are not the type its name claimed is deleted from the
 * bucket and its reservation is purged. The extension and the browser's own
 * `File.type` are never trusted on their own.
 */
export async function confirmEvidenceUploadAction(input: {
  evidenceId: string
}): Promise<Result<{ evidenceId: string; scanStatus: string }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ evidenceId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_evidence_upload_confirm", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const target = await db.disputeEvidenceUploadTarget(g.actor, parsed.data.evidenceId)

    if (target === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    if (target.status === "uploaded") {
      return { ok: true, data: { evidenceId: target.id, scanStatus: target.scanStatus } }
    }

    const storage = getR2Storage()

    let head: { sizeBytes: number } | null

    try {
      head = await storage.headObject(target.storageKey)
    } catch (error) {
      logger.error("dispute_evidence_head_failed", { reason: error })

      return { ok: false, error: GENERIC_ERROR }
    }

    if (head === null) {
      await abandonEvidenceUpload(g.actor, target.id, target.storageKey, null)

      return { ok: false, error: "The upload did not arrive. Try attaching the file again." }
    }

    if (head.sizeBytes !== Number(target.sizeBytes ?? 0)) {
      await abandonEvidenceUpload(g.actor, target.id, target.storageKey, head.sizeBytes)

      return { ok: false, error: evidenceRejectionMessage("too_large") }
    }

    let bytes: Uint8Array | null

    try {
      bytes = await storage.readObjectHead(target.storageKey, SNIFF_BYTES)
    } catch (error) {
      logger.error("dispute_evidence_sniff_failed", { reason: error })

      return { ok: false, error: GENERIC_ERROR }
    }

    if (bytes === null || !contentMatchesDeclaredType(bytes, target.contentType ?? "")) {
      await abandonEvidenceUpload(g.actor, target.id, target.storageKey, head.sizeBytes)

      return {
        ok: false,
        error: "That file's contents do not match its type. Upload the original file, or save it again as PDF, PNG, JPG, WEBP or TXT.",
      }
    }

    const confirmed = await db.confirmDisputeEvidenceUpload(g.actor, target.id, head.sizeBytes)

    // The scan is asked for after the database has accepted the bytes, never
    // before. A queue that is down delays the scan; it does not lose the file.
    try {
      await enqueueJob({
        type: "scan_file",
        payload: { fileId: target.id },
        dedupeKey: `scan_file:dispute_evidence:${target.id}:0`,
      })
    } catch {
      logger.error("dispute_evidence_scan_enqueue_failed", { evidenceId: target.id })
    }

    return { ok: true, data: { evidenceId: target.id, scanStatus: confirmed.scanStatus } }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_upload_confirm", error) }
  }
}

/** Delete the object and the reservation it belonged to, in that order. */
async function abandonEvidenceUpload(
  actor: string,
  evidenceId: string,
  storageKey: string,
  actualSize: number | null,
): Promise<void> {
  try {
    await getR2Storage().deleteObject(storageKey)
  } catch (error) {
    logger.error("dispute_evidence_upload_cleanup_failed", { reason: error })
  }

  try {
    await db.purgeDisputeEvidenceUpload(actor, evidenceId)
  } catch (error) {
    logger.error("dispute_evidence_purge_failed", { reason: error })
  }

  logger.warn("dispute_evidence_upload_abandoned", { evidenceId, actualSize })
}

/** A person cancels an upload that is in flight, or that failed half way. */
export async function abortEvidenceUploadAction(input: {
  evidenceId: string
}): Promise<Result<{ ok: true }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ evidenceId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  try {
    const target = await db.disputeEvidenceUploadTarget(g.actor, parsed.data.evidenceId)

    if (target !== null && target.status === "pending") {
      await abandonEvidenceUpload(g.actor, target.id, target.storageKey, null)
    }

    return { ok: true, data: { ok: true } }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_upload_abort", error) }
  }
}

/** Ask the scanner again, for a scan that failed or never came back. */
export async function retryEvidenceScanAction(input: {
  evidenceId: string
}): Promise<Result<{ scanStatus: string }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ evidenceId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_evidence_scan_retry", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const retried = await db.retryDisputeEvidenceScan(g.actor, parsed.data.evidenceId)

    try {
      await enqueueJob({
        type: "scan_file",
        payload: { fileId: parsed.data.evidenceId },
        dedupeKey: `scan_file:dispute_evidence:${parsed.data.evidenceId}:retry:${Date.now()}`,
      })
    } catch {
      logger.error("dispute_evidence_scan_retry_enqueue_failed", { evidenceId: parsed.data.evidenceId })
    }

    return { ok: true, data: { scanStatus: retried.status } }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_scan_retry", error) }
  }
}

/**
 * A short-lived signed link to one clean file, and the audit row that records
 * the download.
 *
 * The role is checked twice: by the guard, and again inside the SQL function
 * that refuses anything that is not a clean, uploaded file. The key never
 * leaves the server; only the 60-second URL does.
 */
export async function downloadEvidenceAction(input: {
  evidenceId: string
}): Promise<Result<{ url: string; filename: string; expiresInSeconds: number }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ evidenceId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_evidence_download", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const target = await db.disputeEvidenceDownloadTarget(g.actor, parsed.data.evidenceId)

    if (target === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    const filename = target.originalName === null || target.originalName === ""
      ? "evidence"
      : target.originalName

    const url = await getR2Storage().presignGetUrl({
      key: target.storageKey,
      filename,
      expiresInSeconds: EVIDENCE_DOWNLOAD_TTL_SECONDS,
    })

    // After the link exists, so the row records a download rather than an
    // attempt. No address, no key, no URL in the row.
    const { error } = await getSupabaseAdminClient()
      .from("audit_log")
      .insert({
        actor_id: g.actor,
        action: "dispute_evidence.downloaded",
        entity_type: "dispute_evidence",
        entity_id: parsed.data.evidenceId,
        after: {
          dispute_id: target.disputeId,
          order_id: target.orderId,
          size_bytes: target.sizeBytes === null ? null : Number(target.sizeBytes),
          expires_in_seconds: EVIDENCE_DOWNLOAD_TTL_SECONDS,
        },
      })

    if (error !== null) {
      logger.error("dispute_evidence_download_audit_failed", { reason: error.code ?? "unknown" })
    }

    return { ok: true, data: { url, filename, expiresInSeconds: EVIDENCE_DOWNLOAD_TTL_SECONDS } }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_download", error) }
  }
}

/**
 * The list a person works from while attaching files by hand on the Paystack
 * dashboard: names, sizes and scan states. No links, no buyer detail.
 */
export async function downloadEvidenceListAction(input: {
  disputeId: string
}): Promise<Result<{ filename: string; text: string }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ disputeId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_evidence_download_list", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const detail = await db.adminDisputeDetail(g.actor, parsed.data.disputeId)

    if (detail === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    const now = new Date()
    const lines: string[] = [
      `Evidence for ${detail.orderNumber}`,
      `Dispute opened ${detail.openedAt === null ? "unknown" : detail.openedAt}`,
      "",
    ]

    const files = detail.evidence.filter((item) => item.kind === "file")

    if (files.length === 0) {
      lines.push("No files attached.")
    } else {
      for (const item of files) {
        const view = evidenceScanView({
          kind: item.kind,
          scanStatus: item.scanStatus,
          scanRequestedAt: item.scanRequestedAt,
          scannedAt: item.scannedAt,
          now,
          locked: detail.evidenceStatus === "submitted",
        })

        lines.push(
          `${item.originalName ?? "Unnamed file"} | ${formatFileSize(item.sizeBytes)} | ${view.label}`,
        )
      }
    }

    lines.push("", "Files are kept here for the team and attached by hand on the Paystack dashboard.")

    return {
      ok: true,
      data: {
        filename: `evidence-${detail.orderNumber}.txt`,
        text: lines.join("\n"),
      },
    }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_download_list", error) }
  }
}

export async function removeDisputeEvidenceAction(input: {
  evidenceId: string
}): Promise<Result<{ items: number }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z.object({ evidenceId: uuid }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_evidence_remove", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    // The row goes first and its audit row is written by the SQL. The object is
    // deleted afterwards through the same storage path the cleanup sweep and the
    // quarantine job use. A delete that fails leaves an orphaned object under a
    // dispute prefix, which is the safe order: a row pointing at nothing would
    // be worse.
    const removed = await db.removeDisputeEvidence(g.actor, parsed.data.evidenceId)

    if (removed.storageKey !== null && removed.storageKey !== "") {
      try {
        await getR2Storage().deleteObject(removed.storageKey)
      } catch (error) {
        logger.error("dispute_evidence_object_delete_failed", { reason: error })
      }
    }

    return { ok: true, data: { items: removed.items } }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_remove", error) }
  }
}

/** A person says the evidence is not needed, or that they sent it themselves. */
export async function setDisputeEvidenceStatusAction(input: {
  disputeId: string
  status: "drafting" | "submitted" | "not_required"
}): Promise<Result<{ status: string; submittedAt: string | null }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = z
    .object({ disputeId: uuid, status: z.enum(["drafting", "submitted", "not_required"]) })
    .safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("dispute_evidence_status", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const result = await db.setDisputeEvidenceStatus(g.actor, parsed.data.disputeId, parsed.data.status)

    return { ok: true, data: { status: result.status, submittedAt: result.submittedAt } }
  } catch (error) {
    return { ok: false, error: safeError("dispute_evidence_status", error) }
  }
}

const sendSchema = z.object({
  disputeId: uuid,
  customerPhone: z
    .string()
    .trim()
    .min(7, "Paystack asks for a phone number for this dispute.")
    .max(20, "That phone number is too long."),
  includeBuyerEmail: z.boolean().optional(),
  customerName: z.string().trim().max(120).optional(),
})

/**
 * Send the evidence summary to Paystack through the documented Add Evidence
 * endpoint, then record that it was sent.
 *
 * Idempotent per dispute: the status function refuses a second submission, and
 * the first thing this action checks is that the dispute is still in drafting.
 * Nothing here decides the dispute: the provider's answer, or a person, decides.
 */
export async function sendDisputeEvidenceAction(input: {
  disputeId: string
  customerPhone: string
  includeBuyerEmail?: boolean
  customerName?: string
}): Promise<Result<{ evidenceId: number; status: string }>> {
  const g = await guard("disputes:manage")

  if (!g.ok) return g

  const parsed = sendSchema.safeParse(input ?? {})

  if (!parsed.success) {
    const first = parsed.error.issues[0]

    return { ok: false, error: first === undefined ? catalogErrorMessage("invalid_input") : first.message }
  }

  if (!(await withinLimit("dispute_evidence_send", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const detail = await db.adminDisputeDetail(g.actor, parsed.data.disputeId)

    if (detail === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    // One submission per dispute. A second press is a no-op with a clear answer.
    if (detail.evidenceStatus === "submitted") {
      return { ok: false, error: "This evidence was already sent. Nothing was sent again." }
    }

    if (detail.providerDisputeId === null) {
      return { ok: false, error: "Paystack's dispute id is not recorded, so there is nothing to send to." }
    }

    const facts = await db.disputeEvidenceFacts(g.actor, parsed.data.disputeId)

    if (facts === null) {
      return { ok: false, error: catalogErrorMessage("not_found") }
    }

    const submission = buildEvidenceSubmission(
      {
        orderNumber: facts.orderNumber,
        amountKobo: facts.amountKobo,
        currency: facts.currency,
        paidAt: facts.paidAt === null ? null : new Date(facts.paidAt),
        productTitle: facts.productTitle,
        productType: facts.productType,
        entitlementCreatedAt: facts.entitlementCreatedAt === null ? null : new Date(facts.entitlementCreatedAt),
        downloads: facts.downloads,
        firstDownloadAt: facts.firstDownloadAt === null ? null : new Date(facts.firstDownloadAt),
        lastDownloadAt: facts.lastDownloadAt === null ? null : new Date(facts.lastDownloadAt),
        refunds: facts.refunds,
        refundedKobo: facts.refundedKobo,
        refundPolicyVersion: facts.refundPolicyVersion,
        buyerEmail: facts.buyerEmail,
        disputeOpenedAt: facts.disputeOpenedAt === null ? null : new Date(facts.disputeOpenedAt),
        dueAt: facts.dueAt === null ? null : new Date(facts.dueAt),
      },
      {
        customerPhone: parsed.data.customerPhone,
        includeBuyerEmail: parsed.data.includeBuyerEmail === true,
        customerName: parsed.data.customerName ?? facts.buyerName,
      },
    )

    const answer = await getFinanceClient().addDisputeEvidence({
      disputeId: detail.providerDisputeId,
      customerEmail: submission.customer_email,
      customerName: submission.customer_name,
      customerPhone: submission.customer_phone,
      serviceDetails: submission.service_details,
    })

    // Only now, after Paystack has confirmed it holds the evidence.
    const status = await db.setDisputeEvidenceStatus(g.actor, parsed.data.disputeId, "submitted")

    return { ok: true, data: { evidenceId: answer.id, status: status.status } }
  } catch (error) {
    if (error instanceof PaystackError) {
      logger.error("dispute_evidence_send_failed", { code: error.code })

      return {
        ok: false,
        error:
          error.code === "unauthorized"
            ? "Paystack refused our key. Nothing was sent."
            : error.code === "timeout" || error.code === "network"
              ? "Paystack did not answer. Nothing is recorded as sent, so check the dashboard before trying again."
              : "Paystack refused the evidence. Nothing is recorded as sent.",
      }
    }

    return { ok: false, error: safeError("dispute_evidence_send", error) }
  }
}

// ---------------------------------------------------------------------------
// Reconciliation items
// ---------------------------------------------------------------------------

const itemsSchema = z.object({
  status: z.enum(["open", "resolved"]).optional(),
  kind: z
    .enum([
      "paid_at_paystack_not_here",
      "paid_here_absent_at_paystack",
      "amount_differs",
      "currency_differs",
      "duplicate_reference",
      "refund_not_at_paystack",
      "settlement_total",
    ])
    .optional(),
  cursor: z.string().max(2000).optional(),
  limit: z.number().int().min(1).max(50).optional(),
})

export async function listReconciliationItemsAction(input: {
  status?: string
  kind?: string
  cursor?: string
  limit?: number
}): Promise<Result<Page<ReconciliationItemRow>>> {
  const g = await guard("reconciliation:read")

  if (!g.ok) return g

  const parsed = itemsSchema.safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  const cursor = decodeCursor(parsed.data.cursor)

  if (!cursor.ok) {
    return { ok: false, error: catalogErrorMessage("invalid_cursor") }
  }

  if (!(await withinLimit("reconciliation_items", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    return {
      ok: true,
      data: await db.adminReconciliationItems(g.actor, {
        status: parsed.data.status ?? null,
        kind: parsed.data.kind ?? null,
        limit: parsed.data.limit ?? 25,
        cursor: cursor.value,
      }),
    }
  } catch (error) {
    return { ok: false, error: safeError("reconciliation_items", error) }
  }
}

export async function getReconciliationOverviewAction(input?: {
  limit?: number
}): Promise<Result<ReconciliationOverview>> {
  const g = await guard("reconciliation:read")

  if (!g.ok) return g

  const parsed = z.object({ limit: z.number().int().min(1).max(60).optional() }).safeParse(input ?? {})

  if (!parsed.success) {
    return { ok: false, error: catalogErrorMessage("invalid_input") }
  }

  if (!(await withinLimit("reconciliation_overview", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    return { ok: true, data: await db.adminReconciliationOverview(g.actor, parsed.data.limit ?? 30) }
  } catch (error) {
    return { ok: false, error: safeError("reconciliation_overview", error) }
  }
}

const resolveSchema = z.object({
  itemId: bigId,
  note: z
    .string()
    .trim()
    .min(5, "Write at least five characters saying why this is closed.")
    .max(1000, "Keep the note to 1000 characters or fewer."),
})

/** Close one mismatch with a note. It changes no order, no refund and no ledger row. */
export async function resolveReconciliationItemAction(input: {
  itemId: string
  note: string
}): Promise<Result<{ status: string }>> {
  const g = await guard("reconciliation:read")

  if (!g.ok) return g

  const parsed = resolveSchema.safeParse(input ?? {})

  if (!parsed.success) {
    const first = parsed.error.issues[0]

    return { ok: false, error: first === undefined ? catalogErrorMessage("invalid_input") : first.message }
  }

  if (!(await withinLimit("reconciliation_resolve", g.actor))) {
    return { ok: false, error: RATE_LIMITED }
  }

  try {
    const result = await db.resolveReconciliationItem(g.actor, BigInt(parsed.data.itemId), parsed.data.note)

    return { ok: true, data: result }
  } catch (error) {
    if (error instanceof FinanceRpcError) {
      return { ok: false, error: catalogErrorMessage(error.code) }
    }

    logger.error("reconciliation_resolve_failed", { error })

    return { ok: false, error: GENERIC_ERROR }
  }
}
