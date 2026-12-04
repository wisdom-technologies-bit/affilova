"use server"

import { z } from "zod"

import { catalogErrorMessage, GENERIC_ERROR } from "@/lib/catalog/errors"
import { buildEvidenceSubmission } from "@/lib/disputes/evidence-summary"
import { logger } from "@/lib/logger"
import { decodeCursor } from "@/lib/pagination/cursor"
import { getFinanceClient } from "@/lib/paystack/finance"
import { PaystackError } from "@/lib/paystack/client"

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
 * Files are not accepted here: the private-bucket upload and the scanner are
 * wired to product files, and reusing them for dispute evidence is a change to
 * the scanning contract that this pass does not make. docs/disputes.md says so
 * plainly.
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
    const removed = await db.removeDisputeEvidence(g.actor, parsed.data.evidenceId)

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
