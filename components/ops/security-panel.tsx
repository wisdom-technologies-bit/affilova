"use client"

import {
  Warning,
  Check,
  CircleNotch,
  SealCheck,
  ShieldWarning,
  WarningCircle,
  X,
  type IconComponent,
} from "@/components/ds/icons"
import { useEffect, useState } from "react"

import { InlineAlert } from "@/components/ds/inline-alert"
import { Section as DsSection } from "@/components/ds/section"
import { formatLagosDateTime, scanStatusLabel, timeAgo } from "@/lib/catalog/format"
// The five words, from the module that owns them. The card renders the list in
// this order, so a reason added there appears here without a second edit.
import { EMAIL_SUPPRESSION_REASONS } from "@/lib/email/reasons"
import { runScannerSelfTestAction, sendTestEmailAction } from "@/lib/ops/actions"
import type {
  EmailOverview,
  JobHeartbeat,
  ScanEventRow,
  SecurityOverview,
  SendTestEmailResult,
} from "@/lib/ops/actions"
import type { ScannerHealth, SelfTestRow } from "@/lib/ops/scanner-selftest"
import {
  getAuthCaptchaProbeStateAction,
  runAuthCaptchaProbeAction,
} from "@/lib/security/auth-captcha-probe-actions"
import type { CaptchaProbeRun, CaptchaProbeVerdict } from "@/lib/security/auth-captcha-probe"

// The admin Security page.
//
// Everything above the button is read-only and arrives from the server action.
// The button is the one-click proof: four known files go through the real scan
// pipeline and the four verdicts are shown next to what each one must be.
//
// Two rules for the whole page:
//   * a state is never shown by colour alone. Every badge carries a word, and the
//     icon is decorative (aria-hidden), so the page reads correctly in a
//     screen reader and in greyscale.
//   * the self-test results arrive in a live region, so a screen reader hears the
//     outcome without the focus moving.

/** How long each cron job may go without a heartbeat before it counts as late. */
const HEARTBEAT_LIMIT_SECONDS: Readonly<Record<string, number>> = {
  "process-queue": 3 * 60,
  "scan-sweep": 10 * 60,
}

const HEARTBEAT_LIMIT_WORDS: Readonly<Record<string, string>> = {
  "process-queue": "three minutes",
  "scan-sweep": "ten minutes",
}

function scannerStateWords(health: ScannerHealth): string {
  if (health.state === "unreachable") {
    return "Unreachable: the service did not answer"
  }

  if (health.state === "degraded") {
    return "Reachable, but not ready to scan"
  }

  return "Ready"
}

function formatAge(seconds: number): string {
  if (seconds < 90) {
    return `${seconds} seconds ago`
  }

  if (seconds < 5400) {
    const minutes = Math.round(seconds / 60)

    return `${minutes} minutes ago`
  }

  const hours = Math.round(seconds / 3600)

  return hours === 1 ? "1 hour ago" : `${hours} hours ago`
}

function heartbeatStateWords(beat: JobHeartbeat): { label: string; late: boolean } {
  const limit = HEARTBEAT_LIMIT_SECONDS[beat.job]

  if (limit === undefined) {
    return { label: "No expected interval recorded for this job", late: false }
  }

  if (beat.ageSeconds <= limit) {
    return { label: "On time", late: false }
  }

  return {
    label: `Late: expected within ${HEARTBEAT_LIMIT_WORDS[beat.job] ?? `${limit} seconds`}`,
    late: true,
  }
}

function statusWord(value: string): string {
  const known = [
    "not_scanned",
    "queued",
    "scanning",
    "clean",
    "infected",
    "rejected",
    "needs_review",
    "error",
  ]

  return known.includes(value) ? scanStatusLabel(value as Parameters<typeof scanStatusLabel>[0]) : value
}

/** The reason a send failed, in words a person reads rather than a machine word. */
const EMAIL_REASON_WORDS: Readonly<Record<string, string>> = {
  unauthorized: "Unauthorized",
  ip_not_authorized: "Blocked IP address",
  invalid_sender: "Invalid sender",
  invalid_request: "Invalid request",
  quota: "Quota or rate limit",
  provider_error: "Provider error",
  network: "Network",
  not_configured: "Not configured",
}

/**
 * The word a suppression reason is shown as.
 *
 * The same five words the table accepts, said the way a person would say them.
 * The stored value is never shown: it is a database word, not a sentence.
 */
function suppressionReasonWord(reason: string): string {
  switch (reason) {
    case "hard_bounce":
      return "Hard bounce"
    case "complaint":
      return "Spam complaint"
    case "blocked":
      return "Blocked by the mailbox"
    case "invalid":
      return "Invalid address"
    case "unsubscribed":
      return "Unsubscribed"
    default:
      return reason
  }
}

function emailReasonWord(reason: string): string {
  return EMAIL_REASON_WORDS[reason] ?? reason
}

function Badge({
  tone,
  children,
  icon: Icon,
}: {
  tone: "good" | "bad" | "neutral"
  children: string
  /** Optional, and decorative: the word next to it carries the state. */
  icon?: IconComponent
}) {
  const classes =
    tone === "good"
      ? "border-success/40 bg-success-subtle text-success"
      : tone === "bad"
        ? "border-danger/40 bg-danger-subtle text-danger"
        : "border-border bg-surface-muted text-text-muted"

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption font-medium ${classes}`}
    >
      {Icon === undefined ? null : <Icon aria-hidden="true" className="h-3.5 w-3.5" />}
      {children}
    </span>
  )
}

// The card every block on this page sits in. It is the design system's Section,
// so the heading is the same h2 at the same size as every other panel, and the
// edge is the same 1px border with no shadow.
function Section({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <DsSection title={title} description={description}>
      {children}
    </DsSection>
  )
}

function ScannerSection({ health }: { health: ScannerHealth }) {
  return (
    <Section
      title="Scanner"
      description="The service that downloads, types and scans every uploaded file."
    >
      <dl className="grid gap-3 text-dense sm:grid-cols-3">
        <div>
          <dt className="text-caption font-medium text-text-muted">Service</dt>
          <dd className="mt-1">
            <Badge tone={health.state === "ok" ? "good" : "bad"}>{scannerStateWords(health)}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-caption font-medium text-text-muted">Engine</dt>
          <dd className="mt-1">
            <Badge tone="neutral">Bouncer</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-caption font-medium text-text-muted">Signature age</dt>
          <dd className="mt-1">
            {/* Bouncer keeps its own detection data on its side, so /healthz has
                no signature age to report and there is nothing here to check. */}
            <Badge tone="neutral">not applicable</Badge>
          </dd>
        </div>
      </dl>
    </Section>
  )
}

function PipelineSection({
  scan,
  now,
}: {
  scan: SecurityOverview["scan"]
  now: Date
}) {
  const entries = Object.entries(scan.counts)

  return (
    <Section
      title="Scan pipeline"
      description="Where every uploaded file stands right now, and how much scanning has happened."
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <dl className="grid grid-cols-2 gap-3 text-dense sm:grid-cols-4 lg:col-span-2">
          {entries.map(([status, count]) => (
            <div key={status} className="rounded-md border border-border p-3">
              <dt className="text-caption text-text-muted">{statusWord(status)}</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{count}</dd>
            </div>
          ))}
        </dl>

        <dl className="space-y-3 text-dense">
          <div>
            <dt className="text-caption font-medium text-text-muted">Oldest waiting file</dt>
            <dd className="mt-1 text-foreground">
              {scan.oldestQueuedMinutes === null
                ? "Nothing is waiting"
                : `${scan.oldestQueuedMinutes} minutes`}
            </dd>
          </div>
          <div>
            <dt className="text-caption font-medium text-text-muted">Last 24 hours</dt>
            <dd className="mt-1 text-foreground">{scan.scansLast24h} scan answers</dd>
          </div>
          <div>
            <dt className="text-caption font-medium text-text-muted">Infections, 30 days</dt>
            <dd className="mt-1 text-foreground">{scan.infectedLast30d}</dd>
          </div>
          <p className="text-caption text-text-muted">Read at {formatLagosDateTime(now.toISOString())}.</p>
        </dl>
      </div>
    </Section>
  )
}

function JobsSection({ jobs }: { jobs: SecurityOverview["jobs"] }) {
  const entries = Object.entries(jobs.counts)

  return (
    <Section
      title="Background jobs"
      description="The queue that drives scanning and cleanup, and when each schedule last ran."
    >
      <dl className="grid grid-cols-2 gap-3 text-dense sm:grid-cols-5">
        {entries.map(([status, count]) => (
          <div key={status} className="rounded-md border border-border p-3">
            <dt className="text-caption capitalize text-text-muted">{status}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{count}</dd>
          </div>
        ))}
      </dl>

      <dl className="mt-4 grid gap-3 text-dense sm:grid-cols-2">
        <div>
          <dt className="text-caption font-medium text-text-muted">Oldest queued job</dt>
          <dd className="mt-1 text-foreground">
            {jobs.oldestQueuedMinutes === null ? "Nothing is queued" : `${jobs.oldestQueuedMinutes} minutes`}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-medium text-text-muted">Dead jobs</dt>
          <dd className="mt-1">
            <Badge tone={jobs.deadCount === 0 ? "good" : "bad"}>
              {jobs.deadCount === 0 ? "None" : `${jobs.deadCount} gave up`}
            </Badge>
          </dd>
        </div>
      </dl>

      {jobs.heartbeats.length === 0 ? (
        <p className="mt-4 text-dense text-text-muted">
          No schedule has recorded a run yet. If the cron has just been set up, this fills in on the
          next tick.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {jobs.heartbeats.map((beat) => {
            const state = heartbeatStateWords(beat)

            return (
              <li
                key={beat.job}
                className="flex flex-col gap-1 rounded-md border border-border p-3 text-dense sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium text-foreground">{beat.job}</p>
                  <p className="text-caption text-text-muted">
                    Last run {formatAge(beat.ageSeconds)}
                    {beat.lastDurationMs === null ? "" : `, took ${beat.lastDurationMs} ms`}
                    {beat.lastStatus === null ? "" : `, finished ${beat.lastStatus}`}
                  </p>
                </div>
                <Badge tone={state.late ? "bad" : "good"}>{state.label}</Badge>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

function EventsSection({ events, now }: { events: readonly ScanEventRow[]; now: Date }) {
  return (
    <Section
      title="Recent scan results"
      description="The last answers from the scanner. No file names and no vendors: this counts verdicts."
    >
      {events.length === 0 ? (
        <p className="text-dense text-text-muted">No scan has answered yet.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-dense">
              <caption className="sr-only">The most recent scan results, newest first</caption>
              <thead>
                <tr className="border-b border-border text-left text-caption font-medium text-text-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Verdict
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Detail
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Engine
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Signatures
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    When
                  </th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={`${event.createdAt}-${event.verdict}-${event.detail ?? ""}`} className="border-b border-border">
                    <td className="py-2 pr-4 text-foreground">{statusWord(event.verdict)}</td>
                    <td className="py-2 pr-4 font-mono text-caption text-foreground">{event.detail ?? "—"}</td>
                    <td className="py-2 pr-4 text-foreground">{event.engine ?? "—"}</td>
                    <td className="py-2 pr-4 tabular-nums text-foreground">{event.signatureVersion ?? "—"}</td>
                    <td className="py-2 text-foreground">
                      <span className="block">{formatLagosDateTime(event.createdAt)}</span>
                      <span className="block text-caption text-text-muted">{timeAgo(event.createdAt, now)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {events.map((event) => (
              <li key={`${event.createdAt}-${event.verdict}-${event.detail ?? ""}`} className="rounded-md border border-border p-3">
                <p className="text-dense font-medium text-foreground">{statusWord(event.verdict)}</p>
                <p className="font-mono text-caption text-foreground">{event.detail ?? "—"}</p>
                <p className="mt-1 text-caption text-text-muted">
                  {event.engine ?? "—"} · signatures {event.signatureVersion ?? "—"}
                </p>
                <p className="text-caption text-text-muted">{formatLagosDateTime(event.createdAt)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  )
}

function ResultCell({ passed }: { passed: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-dense font-medium ${passed ? "text-foreground" : "text-danger"}`}
    >
      {passed ? (
        <Check aria-hidden="true" className="h-4 w-4" />
      ) : (
        <X aria-hidden="true" className="h-4 w-4" />
      )}
      {passed ? "Passed" : "Failed"}
    </span>
  )
}

/** The outcome of a run: the sentence, the error, or the four rows. */
export function SelfTestResults({
  rows,
  summary,
  error,
}: {
  rows: readonly SelfTestRow[] | null
  summary: string
  error: string | null
}) {
  return (
    <div aria-live="polite" className="mt-4">
      {error === null ? null : (
        <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-dense text-danger">
          {error}
        </p>
      )}

      {summary === "" ? null : <p className="mb-3 text-dense font-medium text-foreground">{summary}</p>}

      {rows === null || rows.length === 0 ? null : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-dense">
              <caption className="sr-only">Self-test results, one row per sample file</caption>
              <thead>
                <tr className="border-b border-border text-left text-caption font-medium text-text-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Sample
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Expected
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Actual
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Time
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Result
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name} className="border-b border-border align-top">
                    <th scope="row" className="py-2 pr-4 text-left font-mono text-caption font-medium text-foreground">
                      {row.name}
                    </th>
                    <td className="py-2 pr-4 text-foreground">{row.expected}</td>
                    <td className="py-2 pr-4 text-foreground">{row.actual}</td>
                    <td className="py-2 pr-4 tabular-nums text-foreground">{row.durationMs} ms</td>
                    <td className="py-2">
                      <ResultCell passed={row.passed} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {rows.map((row) => (
              <li key={row.name} className="rounded-md border border-border p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-mono text-caption font-medium text-foreground">{row.name}</p>
                  <ResultCell passed={row.passed} />
                </div>
                <p className="mt-1 text-caption text-text-muted">Expected {row.expected}</p>
                <p className="text-caption text-text-muted">Actual {row.actual}</p>
                <p className="text-caption text-text-muted">{row.durationMs} ms</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function paymentsModeWords(mode: SecurityOverview["payments"]["mode"]): {
  label: string
  good: boolean
} {
  if (mode === "test") {
    return { label: "Test mode: no real money moves", good: true }
  }

  if (mode === "live") {
    return { label: "Live mode: real money moves", good: true }
  }

  if (mode === "invalid") {
    return { label: "The Paystack secret key is not a test or live key", good: false }
  }

  return { label: "Not configured: no Paystack secret key is set", good: false }
}

function PaymentsSection({ payments }: { payments: SecurityOverview["payments"] }) {
  const mode = paymentsModeWords(payments.mode)
  const entries = Object.entries(payments.webhookEvents)

  return (
    <Section
      title="Payments"
      description="Which Paystack mode this deployment talks to, and how the webhook deliveries of the last day ended."
    >
      <dl className="grid gap-4 text-dense lg:grid-cols-3">
        <div>
          <dt className="text-caption font-medium text-text-muted">Paystack</dt>
          <dd className="mt-1">
            <Badge tone={mode.good ? "good" : "bad"}>{mode.label}</Badge>
          </dd>
        </div>

        <div className="lg:col-span-2">
          <dt className="text-caption font-medium text-text-muted">
            Webhook events, last {payments.windowHours} hours
          </dt>
          <dd className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {entries.map(([status, count]) => (
              <div key={status} className="rounded-md border border-border p-3">
                <p className="text-caption capitalize text-text-muted">{status}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{count}</p>
              </div>
            ))}
          </dd>
        </div>
      </dl>

      {payments.webhookEvents.failed === undefined ? null : (
        <p className="mt-3 text-caption text-text-muted">
          A failed delivery is one Paystack will send again: the database or Paystack itself was
          unreachable when it arrived.
        </p>
      )}
    </Section>
  )
}

/**
 * The payout half: how many withdrawals are in each state, and whether the
 * Paystack balance can still cover the ones already approved.
 *
 * The balance is shown as unknown when it could not be read, never as zero, and
 * the low-balance warning only appears when there is a balance to compare.
 */
function PayoutsSection({ payouts }: { payouts: SecurityOverview["payouts"] }) {
  const entries = Object.entries(payouts.counts)
  const balance =
    payouts.paystackBalanceKobo === null
      ? null
      : `₦${(Number(payouts.paystackBalanceKobo) / 100).toLocaleString("en-NG", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`

  return (
    <Section
      title="Payouts"
      description="Withdrawals by state, the Paystack balance behind them, and how long the oldest request has been waiting."
    >
      <dl className="grid gap-4 text-dense lg:grid-cols-3">
        <div>
          <dt className="text-caption font-medium text-text-muted">Paystack balance</dt>
          <dd className="mt-1 flex items-center gap-2">
            <span className="text-lg font-semibold tabular-nums text-foreground">
              {balance ?? "Unknown"}
            </span>
            {payouts.lowBalance ? <Badge tone="bad">Below approved payouts</Badge> : null}
          </dd>
        </div>

        <div>
          <dt className="text-caption font-medium text-text-muted">
            Failed, last 7 days
          </dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
            {payouts.failedLast7d}
          </dd>
        </div>

        <div>
          <dt className="text-caption font-medium text-text-muted">
            Oldest request waiting
          </dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
            {payouts.oldestRequestedMinutes === null
              ? "Nothing waiting"
              : `${payouts.oldestRequestedMinutes} min`}
          </dd>
        </div>
      </dl>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {entries.map(([status, count]) => (
          <div key={status} className="rounded-md border border-border p-3">
            <dt className="text-caption capitalize text-text-muted">{status}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{count}</dd>
          </div>
        ))}
      </dl>

      {payouts.lowBalance ? (
        <p className="mt-3 text-caption text-text-muted">
          The balance cannot cover every approved and processing withdrawal, so the transfer job
          puts its batch back and logs an error. Top the Paystack balance up.
        </p>
      ) : null}
    </Section>
  )
}

/** One line of the configuration health: a word, and an icon that repeats it. */
function HealthRow({
  label,
  tone,
  text,
}: {
  label: string
  tone: "good" | "bad" | "warn"
  text: string
}) {
  return (
    <div className="flex items-start gap-2">
      {tone === "good" ? (
        <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" />
      ) : tone === "bad" ? (
        <X aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      ) : (
        <Warning aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
      )}
      <div>
        <p className="text-caption font-medium text-text-muted">{label}</p>
        <p className="text-dense text-foreground">{text}</p>
      </div>
    </div>
  )
}

function apiKeyWords(kind: EmailOverview["health"]["apiKeyKind"]): { tone: "good" | "bad"; text: string } {
  if (kind === "api") {
    return { tone: "good", text: "An API key is set" }
  }

  if (kind === "smtp") {
    return { tone: "bad", text: "An SMTP key is set, not an API key" }
  }

  if (kind === "unknown") {
    return { tone: "bad", text: "A key is set, but it does not look like a Brevo API key" }
  }

  return { tone: "bad", text: "No API key is set" }
}

function fromWords(
  kind: EmailOverview["health"]["fromDomainKind"],
): { tone: "good" | "bad"; text: string } {
  if (kind === "own") {
    return { tone: "good", text: "An address on your own domain" }
  }

  if (kind === "free_mail") {
    return { tone: "bad", text: "A free mail domain, which Brevo does not accept" }
  }

  if (kind === "invalid") {
    return { tone: "bad", text: "Not a plain address" }
  }

  return { tone: "bad", text: "No sender address is set" }
}

function optionalWords(present: boolean, missing: string): { tone: "good" | "warn"; text: string } {
  return present ? { tone: "good", text: "Set" } : { tone: "warn", text: missing }
}

/**
 * The email half: what the deployment is configured with, what failed in the last
 * day, and one button that sends a real message to the signed-in admin.
 *
 * Nothing on this card is a value. The key is "an API key" or "an SMTP key", the
 * sender is "on your own domain" or "a free mail domain", and no address appears
 * anywhere: not the sender, not the recipient, not the admin's own.
 */
function EmailSection({ email, now }: { email: EmailOverview; now: Date }) {
  const key = apiKeyWords(email.health.apiKeyKind)
  const from = fromWords(email.health.fromDomainKind)
  const replyTo = optionalWords(email.health.replyToPresent, "Not set: a reply reaches nobody")
  const orderSecret = optionalWords(
    email.health.orderAccessSecretPresent,
    "Not set or too short: download links cannot be signed",
  )
  const stepUpSecret = optionalWords(
    email.health.stepUpSecretPresent,
    "Not set or too short: step-up codes cannot be issued",
  )

  const failing = Object.entries(email.last24h.byReason).filter(([, count]) => count > 0)

  return (
    <Section
      title="Email"
      description="The Brevo settings this deployment is using, and what failed to send in the last 24 hours. No address is shown anywhere on this card."
    >
      <div className="flex items-center gap-2">
        <Badge tone={email.health.ready ? "good" : "bad"}>
          {email.health.ready ? "Ready to send" : "Not ready to send"}
        </Badge>
      </div>

      <div className="mt-4 grid gap-4 text-dense sm:grid-cols-2 lg:grid-cols-3">
        <HealthRow label="Brevo key" tone={key.tone} text={key.text} />
        <HealthRow label="Sender address" tone={from.tone} text={from.text} />
        <HealthRow label="Reply-to" tone={replyTo.tone} text={replyTo.text} />
        <HealthRow label="Download link secret" tone={orderSecret.tone} text={orderSecret.text} />
        <HealthRow label="Step-up secret" tone={stepUpSecret.tone} text={stepUpSecret.text} />
      </div>

      {email.health.problems.length === 0 ? null : (
        <ul className="mt-4 space-y-2">
          {email.health.problems.map((problem) => (
            <li key={problem} className="rounded-md border border-border bg-surface-muted px-3 py-2 text-dense text-foreground">
              {problem}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6">
        <h3 className="text-dense font-semibold text-foreground">Failures, last 24 hours</h3>

        {!email.failuresAvailable ? (
          <p className="mt-2 text-dense text-text-muted">
            The failure table is not readable for your role.
          </p>
        ) : email.last24h.total === 0 ? (
          <p className="mt-2 text-dense text-text-muted">No send has failed in the last 24 hours.</p>
        ) : (
          <>
            <p className="mt-2 text-dense text-foreground">
              {email.last24h.total === 1 ? "1 failed send" : `${email.last24h.total} failed sends`}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {failing.map(([reason, count]) => (
                <div key={reason} className="rounded-md border border-border p-3">
                  <dt className="text-caption text-text-muted">{emailReasonWord(reason)}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{count}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>

      <div className="mt-6">
        <h3 className="text-dense font-semibold text-foreground">Recent failures</h3>

        {!email.failuresAvailable ? null : email.recent.length === 0 ? (
          <p className="mt-2 text-dense text-text-muted">Nothing has failed yet.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-dense">
              <caption className="sr-only">The last ten failed sends, newest first</caption>
              <thead>
                <tr className="border-b border-border text-left text-caption font-medium text-text-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">Template</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Reason</th>
                  <th scope="col" className="py-2 font-medium">When</th>
                </tr>
              </thead>
              <tbody>
                {email.recent.map((row) => (
                  <tr key={`${row.createdAt}-${row.reason}-${row.template}`} className="border-b border-border">
                    <td className="py-2 pr-4 font-mono text-caption text-foreground">{row.template}</td>
                    <td className="py-2 pr-4 tabular-nums text-foreground">{row.status}</td>
                    <td className="py-2 pr-4 text-foreground">{emailReasonWord(row.reason)}</td>
                    <td className="py-2 text-foreground">
                      <span className="block">{formatLagosDateTime(row.createdAt)}</span>
                      <span className="block text-caption text-text-muted">{timeAgo(row.createdAt, now)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-6">
        <h3 className="text-dense font-semibold text-foreground">Suppressed addresses</h3>

        {!email.suppressions.available ? (
          <p className="mt-2 text-dense text-text-muted">
            The suppression list is not readable for your role.
          </p>
        ) : email.suppressions.summary.total === 0 ? (
          <p className="mt-2 text-dense text-text-muted">
            Nothing is suppressed. An address is added when Brevo reports a hard bounce, a block, an
            invalid address, an unsubscribe or a spam complaint, and nothing is sent to it again.
          </p>
        ) : (
          <>
            <p className="mt-2 text-dense text-foreground">
              {email.suppressions.summary.total === 1
                ? "1 address is not being written to"
                : `${email.suppressions.summary.total} addresses are not being written to`}
              . Counts only: the list holds a hash, never an address.
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {EMAIL_SUPPRESSION_REASONS.map((reason) => {
                const count = email.suppressions.summary.byReason[reason] ?? 0

                return (
                  <div key={reason} className="rounded-md border border-border p-3">
                    <dt className="text-caption text-text-muted">{suppressionReasonWord(reason)}</dt>
                    <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{count}</dd>
                  </div>
                )
              })}
            </dl>
          </>
        )}
      </div>

      <TestEmailButton />
    </Section>
  )
}

function TestEmailButton() {
  const [result, setResult] = useState<SendTestEmailResult | null>(null)
  const [sending, setSending] = useState(false)

  async function send(): Promise<void> {
    if (sending) {
      return
    }

    setSending(true)
    setResult(null)

    const answer = await sendTestEmailAction()

    setResult(answer)
    setSending(false)
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={() => {
          void send()
        }}
        disabled={sending}
        className="inline-flex min-h-control-md items-center gap-2 rounded-md bg-brand-600 px-4 text-dense font-medium text-white transition-colors duration-150 hover:bg-brand-700 focus-ring disabled:opacity-60"
      >
        {sending ? <CircleNotch aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
        {sending ? "Sending…" : "Send test email"}
      </button>

      <p className="mt-2 text-caption text-text-muted">
        Sends one plain message to your own address, through the real sender. Three an hour.
      </p>

      <div aria-live="polite" className="mt-2 text-dense">
        {result === null ? null : result.ok ? (
          <p className="text-success">Sent. Check your inbox.</p>
        ) : (
          <div className="rounded-md border border-danger/40 bg-danger-subtle px-3 py-2 text-danger">
            <p>{result.error}</p>
            {result.advice === undefined ? null : <p className="mt-1">{result.advice}</p>}
            {result.reason === undefined ? null : (
              <p className="mt-1 font-mono text-caption">{result.reason}</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function SelfTestSection() {
  const [rows, setRows] = useState<readonly SelfTestRow[] | null>(null)
  const [summary, setSummary] = useState<string>("")
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)

  async function run(): Promise<void> {
    if (running) {
      return
    }

    setRunning(true)
    setError(null)
    setSummary("")

    const result = await runScannerSelfTestAction()

    if (result.ok) {
      setRows(result.rows)
      setSummary(
        result.failedCount === 0
          ? `All ${result.passedCount} checks passed.`
          : `${result.passedCount} passed, ${result.failedCount} failed.`,
      )
    } else {
      setRows(null)
      setError(result.error)
    }

    setRunning(false)
  }

  return (
    <Section
      title="Run scanner self-test"
      description="Sends four known files through the same pipeline a real upload uses: the bucket, the scanner, Bouncer and the policies. It creates no product and no file record."
    >
      <button
        type="button"
        onClick={() => {
          void run()
        }}
        disabled={running}
        className="inline-flex min-h-control-md items-center gap-2 rounded-md bg-brand-600 px-4 text-dense font-medium text-white transition-colors duration-150 hover:bg-brand-700 focus-ring disabled:opacity-60"
      >
        {running ? <CircleNotch aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
        {running ? "Running the self-test…" : "Run scanner self-test"}
      </button>

      <p className="mt-2 text-caption text-text-muted">
        Takes a few seconds. Five runs an hour, and each run is recorded in the audit log.
      </p>

      <SelfTestResults rows={rows} summary={summary} error={error} />
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Sign-in bot protection
// ---------------------------------------------------------------------------

/**
 * Where the setup note lives: the repository this console is deployed from. The
 * card links to it rather than restating the whole dashboard walkthrough, and
 * the note holds the exact steps plus the pages they came from.
 */
const AUTH_SETUP_DOC_URL =
  "https://github.com/wisdom-technologies-bit/affilova/blob/main/docs/auth-setup.md"

/** The chip for each verdict: a word, a tone, and a decorative icon. */
const PROBE_VERDICT: Readonly<
  Record<CaptchaProbeVerdict, { label: string; tone: "good" | "bad" | "neutral"; icon: IconComponent }>
> = {
  enforced: { label: "Enforced", tone: "good", icon: SealCheck },
  not_enforced: { label: "Not enforced", tone: "bad", icon: ShieldWarning },
  could_not_check: { label: "Could not check", tone: "neutral", icon: WarningCircle },
}

/**
 * Why the probe could not get an answer, as a sentence a person reads. The
 * words name what happened, never a value: no address, no token, no body.
 */
const PROBE_REASON_WORDS: Readonly<Record<string, string>> = {
  timeout: "The project did not answer within five seconds.",
  network: "The project could not be reached from here.",
  rate_limited: "Supabase rate-limited the attempt (429). Try again in a few minutes.",
  server_error: "Supabase answered with a server error.",
  unauthorized: "The project URL or the anon key was refused.",
  unexpected_response: "Supabase answered with something this probe does not recognise.",
  not_configured: "The Supabase URL or the anon key is not set for this deployment.",
}

/** What the run found, in one sentence, for the live region. */
function probeSentence(run: CaptchaProbeRun): string {
  if (run.verdict === "enforced") {
    return "Enforced. The project refused a sign-in that carried an invalid token, so the check is live."
  }

  if (run.verdict === "not_enforced") {
    return "Not enforced. The project answered an invalid token with the wrong-password message, so the token is being ignored."
  }

  return `Could not check. ${PROBE_REASON_WORDS[run.reason] ?? "The answer did not describe the setting."}`
}

/**
 * The card, in whatever state it is in.
 *
 * Split from the loader below so every state (no run yet, running, a verdict, a
 * refusal) is a plain prop and can be rendered and read in a test.
 */
export function SignInBotProtectionCard({
  run,
  loaded,
  running,
  error,
  onCheck,
}: {
  /** The last run, from the audit row or from the run just made. */
  run: CaptchaProbeRun | null
  /** False until the history has been read once, so "none yet" is not a guess. */
  loaded: boolean
  running: boolean
  error: string | null
  onCheck: () => void
}) {
  const chip = run === null ? null : PROBE_VERDICT[run.verdict]

  return (
    <Section
      title="Sign-in bot protection"
      description="Whether this project's Supabase actually checks the Turnstile token that sign-in, sign-up and password reset send. The probe makes one sign-in attempt with a reserved address and a deliberately invalid token, so no real account is touched."
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {run === null || chip === null ? (
            <Badge tone="neutral" icon={CircleNotch}>
              {loaded ? "Not checked yet" : "Loading…"}
            </Badge>
          ) : (
            <Badge tone={chip.tone} icon={chip.icon}>
              {chip.label}
            </Badge>
          )}

          <p className="mt-2 text-caption text-text-muted">
            {run === null
              ? "No run has been recorded yet."
              : `Last run ${formatLagosDateTime(run.ranAt)}, Lagos time.`}
          </p>
        </div>

        <button
          type="button"
          onClick={onCheck}
          disabled={running}
          aria-busy={running}
          className="inline-flex min-h-control-md w-full items-center justify-center gap-2 rounded-md bg-brand-600 px-4 text-dense font-medium text-white transition-colors duration-150 hover:bg-brand-700 focus-ring disabled:opacity-60 sm:w-auto"
        >
          {running ? <CircleNotch aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
          {running ? "Checking…" : "Check now"}
        </button>
      </div>

      <div aria-live="polite" className="mt-4">
        {error === null ? null : (
          <p
            role="alert"
            className="rounded-md border border-danger/40 bg-danger-subtle px-3 py-2 text-dense text-danger"
          >
            {error}
          </p>
        )}

        {run === null ? null : <p className="text-dense text-foreground">{probeSentence(run)}</p>}
      </div>

      {run === null || run.verdict !== "not_enforced" ? null : (
        <InlineAlert tone="warning" title="Turn the check on in Supabase" className="mt-4">
          <div className="space-y-2">
            <p>
              The forms send a token, but the project is not redeeming it, so the widget protects
              nothing. Three steps in the Supabase dashboard:
            </p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open the project, then Authentication.</li>
              <li>
                Open Attack Protection (called Bot and Abuse Protection in some versions) and turn
                on Enable CAPTCHA protection.
              </li>
              <li>Choose Cloudflare Turnstile, paste the Turnstile secret key, and save.</li>
            </ol>
            <p>
              The exact steps, and the hostnames the widget must be registered on, are in{" "}
              <a href={AUTH_SETUP_DOC_URL} className="font-medium underline underline-offset-2">
                docs/auth-setup.md
              </a>
              .
            </p>
          </div>
        </InlineAlert>
      )}
    </Section>
  )
}

/** The card with its history and its button wired up. */
function SignInBotProtectionSection() {
  const [run, setRun] = useState<CaptchaProbeRun | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The last run comes from the audit row, so a visit to the page shows what the
  // project did last time without making another request to it.
  useEffect(() => {
    let active = true

    void getAuthCaptchaProbeStateAction().then((answer) => {
      if (!active) {
        return
      }

      if (answer.ok) {
        setRun(answer.lastRun)
      } else {
        setError(answer.error)
      }

      setLoaded(true)
    })

    return () => {
      active = false
    }
  }, [])

  async function check(): Promise<void> {
    if (running) {
      return
    }

    setRunning(true)
    setError(null)

    const answer = await runAuthCaptchaProbeAction()

    if (answer.ok) {
      setRun(answer.run)
    } else {
      setError(answer.error)
    }

    setRunning(false)
  }

  return (
    <SignInBotProtectionCard
      run={run}
      loaded={loaded}
      running={running}
      error={error}
      onCheck={() => {
        void check()
      }}
    />
  )
}

export function SecurityPanel({
  overview,
  overviewError,
  nowIso,
}: {
  overview: SecurityOverview | null
  overviewError: string | null
  /** The server's clock, so an age is the same on both sides. */
  nowIso: string
}) {
  const now = new Date(nowIso)

  return (
    <div className="space-y-4">
      {overviewError === null ? null : (
        <div className="flex items-start gap-2 rounded-md border border-destructive/40 px-3 py-2 text-dense text-danger">
          <Warning aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{overviewError}</p>
        </div>
      )}

      {overview === null ? null : (
        <>
          <ScannerSection health={overview.scanner} />
          <PipelineSection scan={overview.scan} now={now} />
          <JobsSection jobs={overview.jobs} />
          <PaymentsSection payments={overview.payments} />
          <PayoutsSection payouts={overview.payouts} />
          <EmailSection email={overview.email} now={now} />
          <SignInBotProtectionSection />
          <EventsSection events={overview.events} now={now} />
        </>
      )}

      {overview === null ? <SignInBotProtectionSection /> : null}

      <SelfTestSection />
    </div>
  )
}
