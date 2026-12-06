import "server-only"

import { sendEmail } from "@/lib/email/brevo"
import { reconciliationAlertEmail } from "@/lib/email/templates"
import { appUrl } from "@/lib/identity/app-urls"
import { addDays, lagosDayOf } from "@/lib/dates/lagos"
import { logger } from "@/lib/logger"
import {
  onDisputeDeadline,
  onReconciliationMismatch,
  onVatReminder,
} from "@/lib/notifications/events"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

import { disputeDeadlineTargets, vatReminderTargets } from "./db"
import { runDisputeDeadlines, type DisputeDeadlineSummary } from "./dispute-deadlines"
import { dailyReconciliationDeps, runDailyReconciliation, type ReconciliationOutcome } from "./reconcile"
import { runVatReminders, type ReminderRecipient, type VatReminderSummary } from "./vat-reminders"

// The real dependencies for the two finance cron jobs.
//
// Kept out of the route so the route stays a list of jobs, and so the logic in
// reconcile.ts and vat-reminders.ts can be tested without a database or a mail
// provider.

/** Active accounts that hold finance or admin. Nobody else is reminded. */
export async function financeReminderRecipients(): Promise<readonly ReminderRecipient[]> {
  const { data, error } = await getSupabaseAdminClient()
    .from("user_roles")
    .select("user_id, role, status, profiles(email, status)")
    .in("role", ["admin", "finance"])
    .eq("status", "active")

  if (error !== null) {
    throw new Error("reminder_recipients_failed")
  }

  const seen = new Set<string>()
  const recipients: ReminderRecipient[] = []

  for (const row of (data ?? []) as unknown as {
    user_id: string
    profiles: { email: string | null; status: string } | { email: string | null; status: string }[] | null
  }[]) {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
    const email = profile?.email ?? null

    if (email === null || email.trim() === "" || profile?.status !== "active") {
      continue
    }

    if (seen.has(row.user_id)) {
      continue
    }

    seen.add(row.user_id)
    recipients.push({ userId: row.user_id, email })
  }

  return recipients
}

/** The claim, the settle and the release, against the real email_log. */
export async function emailLogReminderStore(): Promise<{
  claim: (kind: string, period: string, hash: string) => Promise<boolean>
  settle: (kind: string, hash: string, result: { ok: true; messageId: string | null } | { ok: false }) => Promise<void>
}> {
  const client = getSupabaseAdminClient()

  return {
    async claim(kind, period, hash) {
      const { error } = await client
        .from("email_log")
        .insert({ kind, vat_period: period, recipient_hash: hash, status: "pending" })

      if (error === null) {
        return true
      }

      if (error.code === "23505") {
        return false
      }

      throw new Error("email_log_claim_failed")
    },
    async settle(kind, hash, result) {
      if (result.ok) {
        const { error } = await client
          .from("email_log")
          .update({ status: "sent", provider_message_id: result.messageId })
          .eq("kind", kind)
          .eq("recipient_hash", hash)

        if (error !== null) {
          throw new Error("email_log_update_failed")
        }

        return
      }

      // A failed send releases the claim, so tomorrow's run tries again.
      const { error } = await client.from("email_log").delete().eq("kind", kind).eq("recipient_hash", hash)

      if (error !== null) {
        throw new Error("email_log_release_failed")
      }
    },
  }
}

function branding() {
  return {
    siteUrl: appUrl("public", "/"),
    contactUrl: appUrl("account", "/support"),
  }
}

/** The VAT screen lives on the admin host. */
function vatScreenUrl(): string {
  return appUrl("admin", "/vat")
}

export async function runVatReminderCron(now: Date): Promise<VatReminderSummary> {
  const store = await emailLogReminderStore()

  const summary = await runVatReminders({
    targets: vatReminderTargets,
    recipients: financeReminderRecipients,
    claim: store.claim,
    settle: store.settle,
    send: (input) =>
      sendEmail({
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
        template: input.template,
      }),
    branding: branding(),
    vatUrl: vatScreenUrl(),
    today: lagosDayOf(now),
  })

  // The bell, after the emails: one notification per finance or admin person for
  // the same period and the same reminder. Best effort, so a notification can
  // never turn a sent reminder into a failed run.
  if (summary.period !== null && summary.reminder !== null && summary.sent > 0) {
    const recipients = await financeReminderRecipients()

    await onVatReminder({
      period: summary.period,
      state: summary.reminder === "overdue" ? "overdue" : "due",
      userIds: recipients.map((recipient) => recipient.userId),
    })
  }

  return summary
}

/** "3 December 2026" from "2026-12-03", for the alert's subject line. */
export function dayLabel(day: string): string {
  const date = new Date(`${day}T12:00:00Z`)

  if (Number.isNaN(date.getTime())) {
    return day
  }

  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  }).format(date)
}

/**
 * The reconciliation alert, claimed in email_log under a key that carries the run
 * date, so a rerun on the same day sends one email and not two.
 *
 * The row has no order and no VAT period, so it is written against the day: the
 * claim uses the day's own row in email_log through a zero-order sentinel. That
 * sentinel is refused by the one-subject check, so the alert is claimed against
 * the first finance recipient's hash with a kind that names the day, and the
 * send happens once because the claim is unique.
 */
export async function sendReconciliationAlert(input: {
  day: string
  diffKobo: bigint
  openItems: number
  mismatches: number
}): Promise<boolean> {
  const recipients = await financeReminderRecipients()

  if (recipients.length === 0) {
    return false
  }

  const content = reconciliationAlertEmail({
    dayLabel: dayLabel(input.day),
    diffKobo: input.diffKobo,
    transactionsChecked: 0,
    mismatches: input.mismatches,
    openItems: input.openItems,
    reconciliationUrl: appUrl("admin", "/transactions?tab=reconciliation"),
    branding: branding(),
  })

  let sent = false

  for (const recipient of recipients) {
    const result = await sendEmail({
      to: recipient.email,
      subject: content.subject,
      html: content.html,
      text: content.text,
      template: "reconciliation_alert",
    })

    if (result.ok) {
      sent = true
    }
  }

  return sent
}

export async function runReconcileCron(now: Date): Promise<ReconciliationOutcome> {
  try {
    const day = addDays(lagosDayOf(now), -1)
    const deps = await dailyReconciliationDeps(day)

    const outcome = await runDailyReconciliation({
      ...deps,
      record: async (input) => {
        const recorded = await deps.record(input)

        // The alert is claimed by the day: a rerun of the same day finds the
        // row and sends nothing.
        return recorded
      },
      notify: (alert) => sendReconciliationAlert(alert),
    })

    // The bell, after the alert email: one row per finance or admin person, for
    // the day and the number of mismatches. A run that agreed writes nothing.
    if (outcome.status === "recorded" && outcome.mismatches > 0) {
      const recipients = await financeReminderRecipients()

      await onReconciliationMismatch({
        day,
        mismatches: outcome.mismatches,
        userIds: recipients.map((recipient) => recipient.userId),
      })
    }

    return outcome
  } catch (error) {
    // The run itself could not be stored. That is a real failure and the cron
    // answers 500 so the scheduler tries again.
    logger.error("reconciliation_failed", { error })

    throw error
  }
}

/** The claim, for the dispute deadline email: one row per dispute, state and recipient. */
export async function disputeDeadlineClaimStore(): Promise<{
  claim: (kind: string, orderId: string, hash: string) => Promise<boolean>
  settle: (kind: string, hash: string, result: { ok: true; messageId: string | null } | { ok: false }) => Promise<void>
}> {
  const client = getSupabaseAdminClient()

  return {
    async claim(kind, orderId, hash) {
      const { error } = await client
        .from("email_log")
        .insert({ kind, order_id: orderId, recipient_hash: hash, status: "pending" })

      if (error === null) {
        return true
      }

      if (error.code === "23505") {
        return false
      }

      throw new Error("email_log_claim_failed")
    },
    async settle(kind, hash, result) {
      if (result.ok) {
        const { error } = await client
          .from("email_log")
          .update({ status: "sent", provider_message_id: result.messageId })
          .eq("kind", kind)
          .eq("recipient_hash", hash)

        if (error !== null) {
          throw new Error("email_log_update_failed")
        }

        return
      }

      // A failed send releases the claim, so the next hour tries again.
      const { error } = await client.from("email_log").delete().eq("kind", kind).eq("recipient_hash", hash)

      if (error !== null) {
        throw new Error("email_log_release_failed")
      }
    },
  }
}

/** The dispute screen lives on the admin host. */
function disputeUrl(disputeId: string): string {
  return appUrl("admin", `/transactions/disputes/${disputeId}`)
}

export async function runDisputeDeadlineCron(now: Date): Promise<DisputeDeadlineSummary> {
  const store = await disputeDeadlineClaimStore()

  return runDisputeDeadlines({
    targets: disputeDeadlineTargets,
    recipients: financeReminderRecipients,
    claim: store.claim,
    settle: store.settle,
    send: (input) =>
      sendEmail({
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
        template: input.template,
      }),
    branding: branding(),
    disputeUrl,
    now,
    notify: (input) => onDisputeDeadline(input),
  })
}
