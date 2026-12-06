import { NextResponse } from "next/server"

import {
  lagosDay,
  previousLagosDay,
  purgeOldClicks,
  rollupAffiliateStats,
  scanClickAnomalies,
} from "@/lib/affiliate/stats"
import {
  expirePendingOrders,
  listOrdersNeedingVerification,
  processPaidOrder,
  purgeOldWebhookEvents,
} from "@/lib/commerce/db"
import { runDisputeDeadlineCron, runReconcileCron, runVatReminderCron } from "@/lib/admin/cron"
import { runReconcilePending } from "@/lib/commerce/reconcile"
import { getServerEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { isValidCronSecret } from "@/lib/jobs/cron-auth"
import { getHandler } from "@/lib/jobs/handlers"
import {
  claimJobs,
  completeJob,
  enqueueJob,
  failJob,
  recordHeartbeat,
  releaseJob,
} from "@/lib/jobs/queue"
import { runProcessQueue } from "@/lib/jobs/runner"
import { getPayoutService } from "@/lib/payouts/run"
import { verifyTransaction } from "@/lib/paystack/client"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

// Called by an external scheduler, never by a browser: no caching, and the
// function answers inside the 30 second limit of the caller.
export const dynamic = "force-dynamic"
export const maxDuration = 25

const PROCESS_QUEUE_JOB = "process-queue"
const HEARTBEAT_CHECK_JOB = "heartbeat-check"
const CLEANUP_JOB = "cleanup"
const SCAN_SWEEP_JOB = "scan-sweep"
const RECONCILE_JOB = "reconcile-pending"
const EXPIRE_JOB = "expire-orders"
const ROLLUPS_JOB = "rollups"
const RISK_SCAN_JOB = "risk-scan"
const PAYOUT_RUN_JOB = "payout-run"
const PAYOUT_PROCESS_JOB = "payout-process"
const RECONCILE_DAILY_JOB = "reconcile-daily"
const VAT_REMINDERS_JOB = "vat-reminders"
const PAYOUT_RECONCILE_JOB = "payout-reconcile"
const DISPUTE_DEADLINES_JOB = "dispute-deadlines"
const NOTIFICATIONS_PRUNE_JOB = "notifications-prune"

// The endpoint only accepts these names.
const ALLOWED_JOBS = [
  PROCESS_QUEUE_JOB,
  HEARTBEAT_CHECK_JOB,
  CLEANUP_JOB,
  SCAN_SWEEP_JOB,
  RECONCILE_JOB,
  EXPIRE_JOB,
  ROLLUPS_JOB,
  RISK_SCAN_JOB,
  PAYOUT_RUN_JOB,
  PAYOUT_PROCESS_JOB,
  PAYOUT_RECONCILE_JOB,
  // The three that had a handler but were never listed, so they answered 404:
  // reconcile-daily, vat-reminders and the new dispute-deadlines. See docs/cron.md.
  RECONCILE_DAILY_JOB,
  VAT_REMINDERS_JOB,
  DISPUTE_DEADLINES_JOB,
  NOTIFICATIONS_PRUNE_JOB,
]

// How long a webhook delivery is remembered for duplicate detection. Paystack's
// own retries are over within 72 hours in live mode, so 30 days is generous.
const WEBHOOK_RETENTION_DAYS = 30

// How long a click is kept. Long enough for a year-on-year comparison, short
// enough that the table stays a working set.
const CLICK_RETENTION_MONTHS = 13

// How long a failed email is kept. Long enough to see a pattern across a few
// days, short enough that the diagnostics table stays a working set.
const EMAIL_FAILURE_RETENTION_DAYS = 30

// The expiry sweep is bounded so one call never holds a long lock.
const EXPIRE_BATCH = 500

// The daily job type enqueued by cleanup, and its de-duplication key: one run per
// UTC day, however many times cleanup is called.
const STORAGE_CLEANUP_TYPE = "storage_cleanup"

// The scanning sweep and its de-duplication key: one queued sweep per minute,
// however many times the endpoint is called inside that minute. The sweep itself
// is a normal queued job, run by process-queue, so this endpoint only ever
// enqueues and returns: it stays far inside its time limit.
const SCAN_SWEEP_TYPE = "scan_sweep"

// The schedules whose heartbeats are watched, with the five minute staleness
// rule below. cleanup is deliberately not one of them: it runs once a day, so
// it would always look overdue.
const EXPECTED_JOBS = [PROCESS_QUEUE_JOB, HEARTBEAT_CHECK_JOB]

// process-queue runs every minute; anything older than this is overdue.
const STALE_AFTER_MS = 5 * 60 * 1000

const MAX_HEARTBEAT_ERROR_LENGTH = 200

type RouteContext = { params: Promise<{ job: string }> }

type HeartbeatRow = { job: string; last_run_at: string }

function json(body: Record<string, unknown>, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })
}

function shortMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message.trim().slice(0, MAX_HEARTBEAT_ERROR_LENGTH)
  }

  return "unexpected error"
}

// A heartbeat write must never replace the real answer, so a failure here is
// swallowed: the response is already being built.
async function recordHeartbeatSafely(
  job: string,
  status: string,
  startedAt: number,
  errorText?: string,
): Promise<void> {
  try {
    await recordHeartbeat(job, status, Date.now() - startedAt, errorText ?? null)
  } catch {
    // Nothing useful left to do.
  }
}

// The schedules that have not reported in for more than five minutes, including
// the ones that have never reported at all.
async function staleJobs(): Promise<string[]> {
  const { data, error } = await getSupabaseAdminClient()
    .from("cron_heartbeats")
    .select("job, last_run_at")

  if (error) {
    throw new Error("Could not read cron heartbeats")
  }

  const rows = (data ?? []) as HeartbeatRow[]
  const now = Date.now()

  return EXPECTED_JOBS.filter((name) => {
    const row = rows.find((candidate) => candidate.job === name)

    if (!row) {
      return true
    }

    const lastRunAt = Date.parse(row.last_run_at)

    if (Number.isNaN(lastRunAt)) {
      return true
    }

    return now - lastRunAt > STALE_AFTER_MS
  })
}

// Empty the rate_limits table of windows that can no longer be counted against.
// public.cleanup_rate_limits() returns the number of rows it deleted; the RPC
// answer is treated as untrusted and read defensively.
async function cleanupRateLimits(): Promise<number> {
  const { data, error } = await getSupabaseAdminClient().rpc("cleanup_rate_limits")

  if (error) {
    throw new Error("Could not clean up rate limits")
  }

  if (typeof data === "number") {
    return data
  }

  if (Array.isArray(data) && typeof data[0] === "number") {
    return data[0]
  }

  return 0
}

// Empty the email diagnostics table of rows that can no longer explain anything.
// public.purge_old_email_failures() returns the number of rows it deleted; the
// answer is treated as untrusted and read defensively, like the rate limit one.
async function purgeEmailFailures(): Promise<number> {
  const { data, error } = await getSupabaseAdminClient().rpc("purge_old_email_failures", {
    p_days: EMAIL_FAILURE_RETENTION_DAYS,
  })

  if (error) {
    throw new Error("Could not purge email failures")
  }

  if (typeof data === "number") {
    return data
  }

  if (Array.isArray(data) && typeof data[0] === "number") {
    return data[0]
  }

  return 0
}

// How long a notification is kept. A read row goes after 90 days; any row goes
// after 180, because a notification older than half a year is history that the
// screen it links to already tells.
const NOTIFICATION_READ_RETENTION_DAYS = 90
const NOTIFICATION_TOTAL_RETENTION_DAYS = 180

// Forget notifications that can no longer be useful. The windows are clamped in
// the function, so a mistake here cannot empty the table.
async function pruneNotifications(): Promise<number> {
  const { data, error } = await getSupabaseAdminClient().rpc("prune_notifications", {
    p_read_days: NOTIFICATION_READ_RETENTION_DAYS,
    p_any_days: NOTIFICATION_TOTAL_RETENTION_DAYS,
  })

  if (error) {
    throw new Error("Could not prune notifications")
  }

  return typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : 0
}

// Queue today's storage sweep. The key carries the UTC date, so the database
// refuses a second job for the same day and a retried cleanup cannot stack them.
async function enqueueStorageCleanup(): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10)

  try {
    await enqueueJob({
      type: STORAGE_CLEANUP_TYPE,
      payload: {},
      dedupeKey: `${STORAGE_CLEANUP_TYPE}:${day}`,
    })

    return true
  } catch {
    // The rate limit table is already cleaned; a failed enqueue must not turn
    // the whole run into an error, but the response says it did not happen.
    return false
  }
}

// Queue one scan sweep for this minute.
async function enqueueScanSweep(): Promise<boolean> {
  const minute = new Date().toISOString().slice(0, 16)

  try {
    await enqueueJob({
      type: SCAN_SWEEP_TYPE,
      payload: {},
      dedupeKey: `${SCAN_SWEEP_TYPE}:${minute}`,
    })

    return true
  } catch {
    // A failed enqueue is reported honestly in the body and the sweep runs on
    // the next tick, so this is not a failed run.
    return false
  }
}

export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  // 1. The secret is checked before anything else, and a failure says nothing
  //    beyond "unauthorized".
  let expectedSecret: string

  try {
    expectedSecret = getServerEnv().CRON_SECRET
  } catch {
    return json({ error: "unauthorized" }, 401)
  }

  if (!isValidCronSecret(request.headers.get("authorization"), expectedSecret)) {
    return json({ error: "unauthorized" }, 401)
  }

  // 2. Only the scheduled jobs exist.
  const { job } = await context.params

  if (!ALLOWED_JOBS.includes(job)) {
    return json({ error: "not_found" }, 404)
  }

  const startedAt = Date.now()

  if (job === PROCESS_QUEUE_JOB) {
    try {
      // Per-job failures are counted by the runner, not thrown: a failed job is
      // still a successful run.
      const counts = await runProcessQueue({
        queue: { claimJobs, completeJob, failJob, releaseJob },
        handlers: { get: getHandler },
      })

      await recordHeartbeatSafely(PROCESS_QUEUE_JOB, "ok", startedAt)

      return json({ ok: true, ...counts }, 200)
    } catch (error) {
      await recordHeartbeatSafely(PROCESS_QUEUE_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: PROCESS_QUEUE_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === CLEANUP_JOB) {
    try {
      const deleted = await cleanupRateLimits()

      // Storage cleanup runs once a day, driven from here rather than by its own
      // schedule: one scheduler entry point is easier to reason about than two.
      const storageCleanupQueued = await enqueueStorageCleanup()

      // The webhook delivery log is only useful for as long as a retry can
      // arrive, so the oldest rows go with the same daily sweep.
      const webhookEventsPurged = await purgeOldWebhookEvents(WEBHOOK_RETENTION_DAYS)

      // Clicks are kept for 13 months, then forgotten. A click older than that
      // cannot attribute anything: the attribution window is 30 days.
      const clicksPurged = await purgeOldClicks(CLICK_RETENTION_MONTHS)

      // A failed send leaves one row saying why. Thirty days is long enough to
      // spot a pattern and short enough that the table stays small.
      const emailFailuresPurged = await purgeEmailFailures()

      await recordHeartbeatSafely(CLEANUP_JOB, "ok", startedAt)

      return json(
        {
          ok: true,
          deleted,
          storageCleanupQueued,
          webhookEventsPurged,
          clicksPurged,
          emailFailuresPurged,
        },
        200,
      )
    } catch (error) {
      await recordHeartbeatSafely(CLEANUP_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: CLEANUP_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === SCAN_SWEEP_JOB) {
    try {
      const scanSweepQueued = await enqueueScanSweep()

      await recordHeartbeatSafely(SCAN_SWEEP_JOB, "ok", startedAt)

      return json({ ok: true, scanSweepQueued }, 200)
    } catch (error) {
      await recordHeartbeatSafely(SCAN_SWEEP_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: SCAN_SWEEP_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === RECONCILE_JOB) {
    try {
      const summary = await runReconcilePending({
        listReferences: listOrdersNeedingVerification,
        verifyTransaction,
        processPaidOrder,
      })

      await recordHeartbeatSafely(RECONCILE_JOB, "ok", startedAt)

      return json({ ok: true, ...summary }, 200)
    } catch (error) {
      await recordHeartbeatSafely(RECONCILE_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: RECONCILE_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === EXPIRE_JOB) {
    try {
      const expired = await expirePendingOrders(EXPIRE_BATCH)

      await recordHeartbeatSafely(EXPIRE_JOB, "ok", startedAt)

      return json({ ok: true, expired }, 200)
    } catch (error) {
      await recordHeartbeatSafely(EXPIRE_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: EXPIRE_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === ROLLUPS_JOB) {
    try {
      // Yesterday and today in Lagos time, in one call: today's numbers keep up
      // with the day, and yesterday's are corrected if a late payment landed.
      const now = new Date()
      const rows = await rollupAffiliateStats(previousLagosDay(now), lagosDay(now))

      await recordHeartbeatSafely(ROLLUPS_JOB, "ok", startedAt)

      return json({ ok: true, days: 2, rows }, 200)
    } catch (error) {
      await recordHeartbeatSafely(ROLLUPS_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: ROLLUPS_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === PAYOUT_RUN_JOB) {
    try {
      // Requests automatic withdrawals for every candidate. Inside the time
      // budget the service stops itself and reports what it did.
      const summary = await getPayoutService().runAutoPayouts()

      await recordHeartbeatSafely(PAYOUT_RUN_JOB, "ok", startedAt)

      return json({ ok: true, ...summary }, 200)
    } catch (error) {
      await recordHeartbeatSafely(PAYOUT_RUN_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: PAYOUT_RUN_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === PAYOUT_PROCESS_JOB) {
    try {
      // Sends the approved withdrawals. A low balance releases the batch and is
      // logged as an error, which is what alerts a human.
      const summary = await getPayoutService().processApprovedWithdrawals()

      await recordHeartbeatSafely(PAYOUT_PROCESS_JOB, "ok", startedAt)

      return json({ ok: true, ...summary }, 200)
    } catch (error) {
      await recordHeartbeatSafely(PAYOUT_PROCESS_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: PAYOUT_PROCESS_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === PAYOUT_RECONCILE_JOB) {
    try {
      // Asks Paystack what happened to anything still processing.
      const summary = await getPayoutService().reconcileStuck()

      await recordHeartbeatSafely(PAYOUT_RECONCILE_JOB, "ok", startedAt)

      return json({ ok: true, ...summary }, 200)
    } catch (error) {
      await recordHeartbeatSafely(PAYOUT_RECONCILE_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: PAYOUT_RECONCILE_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === RECONCILE_DAILY_JOB) {
    try {
      // The ledger against Paystack's own balance, once a day at 02:00 Lagos.
      // A difference is stored and, above the threshold, logged at error level
      // so Sentry sees it. A difference never fails this job: it is information,
      // and a 500 here would only store the same row again on the retry.
      const outcome = await runReconcileCron(new Date())

      await recordHeartbeatSafely(RECONCILE_DAILY_JOB, "ok", startedAt)

      return json({ ok: true, ...outcome }, 200)
    } catch (error) {
      await recordHeartbeatSafely(RECONCILE_DAILY_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: RECONCILE_DAILY_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === VAT_REMINDERS_JOB) {
    try {
      // One reminder per finance or admin account, claimed in email_log so a
      // second run in the same day sends nothing.
      const summary = await runVatReminderCron(new Date())

      await recordHeartbeatSafely(VAT_REMINDERS_JOB, "ok", startedAt)

      return json({ ok: true, ...summary }, 200)
    } catch (error) {
      await recordHeartbeatSafely(VAT_REMINDERS_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: VAT_REMINDERS_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === DISPUTE_DEADLINES_JOB) {
    try {
      // One email per dispute per deadline state, claimed in email_log so an
      // hourly schedule sends each warning once.
      const summary = await runDisputeDeadlineCron(new Date())

      await recordHeartbeatSafely(DISPUTE_DEADLINES_JOB, "ok", startedAt)

      return json({ ok: true, ...summary }, 200)
    } catch (error) {
      await recordHeartbeatSafely(DISPUTE_DEADLINES_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: DISPUTE_DEADLINES_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === RISK_SCAN_JOB) {
    try {
      const flags = await scanClickAnomalies()

      await recordHeartbeatSafely(RISK_SCAN_JOB, "ok", startedAt)

      return json({ ok: true, flags }, 200)
    } catch (error) {
      await recordHeartbeatSafely(RISK_SCAN_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: RISK_SCAN_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  if (job === NOTIFICATIONS_PRUNE_JOB) {
    try {
      // Read rows past 90 days and anything past 180 go. One number back, so a
      // quiet week reads as 0 and that is the honest answer.
      const deleted = await pruneNotifications()

      await recordHeartbeatSafely(NOTIFICATIONS_PRUNE_JOB, "ok", startedAt)

      return json({ ok: true, deleted }, 200)
    } catch (error) {
      await recordHeartbeatSafely(NOTIFICATIONS_PRUNE_JOB, "error", startedAt, shortMessage(error))
      logger.error("cron_job_failed", { job: NOTIFICATIONS_PRUNE_JOB, reason: shortMessage(error) })

      return json({ ok: false }, 500)
    }
  }

  try {
    const stale = await staleJobs()

    await recordHeartbeatSafely(HEARTBEAT_CHECK_JOB, "ok", startedAt)

    return json({ ok: true, stale }, 200)
  } catch (error) {
    await recordHeartbeatSafely(HEARTBEAT_CHECK_JOB, "error", startedAt, shortMessage(error))
    logger.error("cron_job_failed", { job: HEARTBEAT_CHECK_JOB, reason: shortMessage(error) })

    return json({ ok: false }, 500)
  }
}
