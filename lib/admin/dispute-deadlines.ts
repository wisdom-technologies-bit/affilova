import "server-only"

import { createHash } from "node:crypto"

import { disputeDeadlineEmail, type BrandingUrls } from "@/lib/email/templates"
import { disputeDeadline, deadlineWords, isWorthWarning, type DeadlineState } from "@/lib/disputes/deadline"
import { formatLagos } from "@/lib/disputes/evidence-summary"
import { logger } from "@/lib/logger"

// The hourly dispute deadline job.
//
// It reads the open disputes whose evidence is not submitted and that have a
// deadline, decides the state with lib/disputes/deadline.ts (one definition of
// "48 hours" for the job and the screen), and queues one email per dispute per
// state to the finance and admin accounts.
//
// "Once per state" is a property of the database, not of this loop: the claim is
// a row in public.email_log keyed by the dispute, the state and the recipient's
// hashed address, so a cron that fires twice in an hour, or a retry after a
// restart, finds the row and sends nothing.
//
// The email carries the order number, the amount and the deadline. Never a
// buyer's address.

export const DISPUTE_DEADLINE_KIND = "dispute_deadline"

/** The same truncated hash the order emails and the VAT reminder use. */
export function recipientHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex")
}

/**
 * The claim key: the dispute, the state, the recipient. The state is in the key
 * so the three warnings are three emails and not one.
 */
export function deadlineClaimKind(disputeId: string, state: DeadlineState): string {
  return `${DISPUTE_DEADLINE_KIND}:${disputeId}:${state}`
}

export interface DeadlineTarget {
  disputeId: string
  orderId: string
  orderNumber: string
  amountKobo: bigint
  currency: string
  openedAt: string | null
  dueAt: string | null
  evidenceStatus: string
}

export interface DeadlineRecipient {
  userId: string
  email: string
}

export interface DisputeDeadlineDeps {
  /** The service-role lookup: open disputes with a deadline and no submission. */
  targets: () => Promise<readonly DeadlineTarget[]>
  /** Active accounts holding finance or admin. Nobody else is reminded. */
  recipients: () => Promise<readonly DeadlineRecipient[]>
  /** Claims one send. True when this caller owns it, false when it is taken. */
  claim: (kind: string, orderId: string, hash: string) => Promise<boolean>
  settle: (
    kind: string,
    hash: string,
    result: { ok: true; messageId: string | null } | { ok: false },
  ) => Promise<void>
  send: (input: {
    to: string
    subject: string
    html: string
    text: string
    template: string
  }) => Promise<{ ok: boolean; messageId?: string | null }>
  branding: BrandingUrls
  /** The absolute address of one dispute on the admin host. */
  disputeUrl: (disputeId: string) => string
  /**
   * The in-app notification for the same dispute and state, one per staff
   * person. Optional and best effort: the email is the primary notice, and a
   * notification can never fail this run.
   */
  notify?: (input: {
    disputeId: string
    orderNumber: string
    state: "open" | "due_soon" | "overdue"
    userIds: readonly string[]
  }) => Promise<void>
  now: Date
}

export interface DisputeDeadlineSummary {
  considered: number
  sent: number
  skipped: number
  failed: number
}

export async function runDisputeDeadlines(
  deps: DisputeDeadlineDeps,
): Promise<DisputeDeadlineSummary> {
  const targets = await deps.targets()
  const summary: DisputeDeadlineSummary = { considered: 0, sent: 0, skipped: 0, failed: 0 }

  if (targets.length === 0) {
    return summary
  }

  const recipients = await deps.recipients()

  if (recipients.length === 0) {
    return summary
  }

  for (const target of targets) {
    const deadline = disputeDeadline(target.dueAt, deps.now)

    // A dispute with no deadline has nothing to warn about, and a state that is
    // not worth warning has already been handled or cannot be acted on.
    if (!isWorthWarning(deadline) || deadline.state === "no_deadline") {
      continue
    }

    summary.considered += 1

    const content = disputeDeadlineEmail({
      state: deadline.state,
      orderNumber: target.orderNumber,
      amountKobo: target.amountKobo,
      dueDate: formatLagos(target.dueAt === null ? null : new Date(target.dueAt)),
      words: deadlineWords(deadline),
      disputeUrl: deps.disputeUrl(target.disputeId),
      branding: deps.branding,
    })

    const kind = deadlineClaimKind(target.disputeId, deadline.state)

    for (const recipient of recipients) {
      const hash = recipientHash(recipient.email)

      let owned = false

      try {
        owned = await deps.claim(kind, target.orderId, hash)
      } catch (error) {
        logger.error("dispute_deadline_claim_failed", { error })
        summary.failed += 1
        continue
      }

      if (!owned) {
        summary.skipped += 1
        continue
      }

      try {
        const result = await deps.send({
          to: recipient.email,
          subject: content.subject,
          html: content.html,
          text: content.text,
          template: DISPUTE_DEADLINE_KIND,
        })

        if (result.ok) {
          await deps.settle(kind, hash, { ok: true, messageId: result.messageId ?? null })
          summary.sent += 1
        } else {
          await deps.settle(kind, hash, { ok: false })
          summary.failed += 1
        }
      } catch (error) {
        logger.error("dispute_deadline_send_failed", { error })
        await deps.settle(kind, hash, { ok: false })
        summary.failed += 1
      }
    }

    // The bell hears about the same dispute and the same state, once per staff
    // person. It runs after the email loop, so a notification problem can never
    // stop a warning going out.
    if (deps.notify !== undefined) {
      try {
        await deps.notify({
          disputeId: target.disputeId,
          orderNumber: target.orderNumber,
          state: deadline.state,
          userIds: recipients.map((recipient) => recipient.userId),
        })
      } catch (error) {
        logger.warn("dispute_deadline_notify_failed", { error })
      }
    }
  }

  return summary
}
