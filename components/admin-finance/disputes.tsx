"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  addDisputeEvidenceAction,
  getDisputeDetailAction,
  listDisputeQueueAction,
  removeDisputeEvidenceAction,
  sendDisputeEvidenceAction,
  setDisputeEvidenceStatusAction,
} from "@/lib/admin/dispute-actions"
import { decideDisputeAction } from "@/lib/admin/finance-actions"
import type { DisputeDetail, DisputeEvidenceItem, DisputeQueue, DisputeQueueRow, EvidenceFacts } from "@/lib/admin/screen-types"
import { formatLagosDate, formatLagosDateTime } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"
import { deadlineTone, deadlineWords, disputeDeadline } from "@/lib/disputes/deadline"
import { buildEvidenceSummary } from "@/lib/disputes/evidence-summary"

import {
  AlertLine,
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  DetailList,
  DetailRow,
  EmptyBlock,
  INPUT_CLASS,
  LABEL_CLASS,
  Money,
  Section,
  StatusTag,
  type Tone,
} from "./ui"

// The disputes screens: the deadline queue and one dispute.
//
// Everything a person reads here is written in words as well as colour: the
// deadline chip says "Due in 2 days", the evidence chip says "Waiting for the
// scanner", and the outcome chip says what Paystack said. A tone is never the
// only signal.
//
// Nothing on these screens decides anything by itself. The decision panel calls
// the same action it always called, with the same permission.

const FILTERS = [
  { key: "needs_decision", label: "Needs a decision" },
  { key: "due_soon", label: "Evidence due soon" },
  { key: "overdue", label: "Overdue" },
  { key: "all", label: "All" },
] as const

type FilterKey = (typeof FILTERS)[number]["key"]

/** "Three disputes need a decision." The count in words, so it is read, not scanned. */
export function countInWords(count: number, singular: string, plural: string): string {
  const words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"]

  if (count <= 10) {
    return `${words[count] ?? String(count)} ${count === 1 ? singular : plural}`
  }

  return `${count} ${plural}`
}

function evidenceTone(status: string): Tone {
  if (status === "submitted") return "positive"
  if (status === "not_required") return "neutral"
  if (status === "drafting") return "warning"
  return "neutral"
}

function evidenceWords(status: string): string {
  if (status === "submitted") return "Evidence sent"
  if (status === "not_required") return "No evidence needed"
  if (status === "drafting") return "Evidence being collected"
  return "No evidence yet"
}

function scanWords(status: string): string {
  switch (status) {
    case "clean":
      return "Scanned and clean"
    case "queued":
      return "Waiting for the scanner"
    case "scanning":
      return "Being scanned"
    case "infected":
      return "Infected: do not send"
    case "error":
      return "The scan failed: do not send"
    default:
      return "Not scanned"
  }
}

function scanTone(status: string): Tone {
  if (status === "clean") return "positive"
  if (status === "infected" || status === "error") return "danger"
  if (status === "queued" || status === "scanning") return "warning"
  return "neutral"
}

function DeadlineChip({ dueAt, now }: { dueAt: string | null; now: Date }) {
  const deadline = disputeDeadline(dueAt, now)
  const tone = deadlineTone(deadline)

  return (
    <StatusTag tone={tone}>
      <span aria-hidden="true" className="mr-1">
        {deadline.state === "overdue" ? "!" : deadline.state === "no_deadline" ? "–" : "◷"}
      </span>
      {deadlineWords(deadline)}
    </StatusTag>
  )
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

export function DisputeQueueView({
  initialQueue,
  initialError = null,
  now,
}: {
  initialQueue: DisputeQueue
  initialError?: string | null
  /** The instant the page was rendered, so the chips agree with the server. */
  now: string
}) {
  const router = useRouter()
  const [queue, setQueue] = useState<DisputeQueue>(initialQueue)
  const [filter, setFilter] = useState<FilterKey>("needs_decision")
  const [error, setError] = useState<string | null>(initialError)
  const [busy, setBusy] = useState(false)
  const asOf = new Date(now)

  async function load(next: FilterKey): Promise<void> {
    setBusy(true)
    setError(null)

    const result = await listDisputeQueueAction({ filter: next })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setQueue(result.data)
  }

  async function more(): Promise<void> {
    if (queue.nextCursor === null) {
      return
    }

    setBusy(true)

    const result = await listDisputeQueueAction({ filter, cursor: queue.nextCursor })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setQueue({ ...result.data, rows: [...queue.rows, ...result.data.rows] })
  }

  return (
    <div className="space-y-4">
      <div aria-live="polite">{error === null ? null : <AlertLine message={error} />}</div>

      <p className="text-dense text-text-muted">
        {countInWords(queue.counts.needsDecision, "dispute needs", "disputes need")} a decision.{" "}
        {countInWords(queue.counts.overdue, "dispute is", "disputes are")} overdue.{" "}
        {countInWords(queue.counts.dueSoon, "dispute is", "disputes are")} due within 48 hours.
      </p>

      <div role="group" aria-label="Filter the disputes" className="flex flex-wrap gap-2">
        {FILTERS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            aria-pressed={entry.key === filter}
            className={
              entry.key === filter
                ? "inline-flex min-h-11 items-center rounded-md bg-brand-ink px-4 text-sm font-semibold text-white"
                : "inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm font-semibold text-brand-ink"
            }
            onClick={() => {
              setFilter(entry.key)
              void load(entry.key)
            }}
            disabled={busy}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {queue.rows.length === 0 ? (
        <EmptyBlock
          title="Nothing needs you here"
          hint="A dispute appears here the moment Paystack reports one, with the deadline it gave us."
        />
      ) : (
        <ul className="space-y-3">
          {queue.rows.map((row) => (
            <li key={row.id}>
              <DisputeCard row={row} now={asOf} />
            </li>
          ))}
        </ul>
      )}

      {queue.nextCursor === null ? null : (
        <div className="flex justify-center">
          <button type="button" className={BUTTON_SECONDARY} onClick={() => void more()} disabled={busy}>
            {busy ? "Loading" : "Load more"}
          </button>
        </div>
      )}

      <p className="text-dense text-text-muted">
        Sorted by the deadline Paystack gave us: the most overdue first, then the soonest, then the
        disputes with no deadline.
      </p>

      <button type="button" className={BUTTON_SECONDARY} onClick={() => router.refresh()} disabled={busy}>
        Refresh
      </button>
    </div>
  )
}

function DisputeCard({ row, now }: { row: DisputeQueueRow; now: Date }) {
  return (
    <article className="rounded-lg border border-border bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link
          href={`/transactions/disputes/${row.id}`}
          className="text-body font-semibold text-brand-600 underline underline-offset-2"
        >
          {row.orderNumber}
        </Link>
        <Money kobo={row.amountKobo} />
      </div>

      <p className="mt-1 text-dense text-text-muted">{row.productTitle ?? "Product not recorded"}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <DeadlineChip dueAt={row.dueAt} now={now} />
        <StatusTag tone={evidenceTone(row.evidenceStatus)}>{evidenceWords(row.evidenceStatus)}</StatusTag>
        {row.providerResolution === null ? null : (
          <StatusTag tone="neutral">Paystack said: {row.providerResolution}</StatusTag>
        )}
        {row.needsDecision ? <StatusTag tone="danger">Needs your decision</StatusTag> : null}
      </div>

      <p className="mt-3 text-dense text-text-muted">
        Opened {row.openedAt === null ? "at an unknown time" : formatLagosDate(row.openedAt)} ·{" "}
        <Link href={`/transactions/disputes/${row.id}`} className="underline underline-offset-2">
          Open the dispute
        </Link>
      </p>
    </article>
  )
}

// ---------------------------------------------------------------------------
// One dispute
// ---------------------------------------------------------------------------

type TimelineEntry = { at: string | null; title: string; detail: string | null }

export function buildTimeline(detail: DisputeDetail): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    { at: detail.openedAt, title: "Dispute opened", detail: detail.note },
    { at: detail.dueAt, title: "Evidence due", detail: null },
  ]

  for (const item of detail.evidence) {
    entries.push({
      at: item.createdAt,
      title: item.kind === "note" ? "Note added" : item.kind === "file" ? "File added" : "Summary saved",
      detail: item.kind === "file" ? `${item.contentType ?? "file"} · ${scanWords(item.scanStatus)}` : null,
    })
  }

  entries.push({
    at: detail.evidenceSubmittedAt,
    title: "Evidence submitted",
    detail: detail.evidenceStatus === "not_required" ? "A person decided no evidence was needed" : null,
  })

  entries.push({
    at: detail.providerResolvedAt,
    title: "Paystack decided",
    detail: detail.providerResolution,
  })

  entries.push({
    at: detail.resolvedAt,
    title: "Decision recorded here",
    detail: detail.outcome === "open" ? null : detail.outcome,
  })

  return entries.filter((entry) => entry.at !== null || entry.detail !== null)
}

export function DisputeDetailView({
  detail: initialDetail,
  facts,
  initialError = null,
  canDecide,
  now,
}: {
  detail: DisputeDetail
  facts: EvidenceFacts
  initialError?: string | null
  canDecide: boolean
  now: string
}) {
  const router = useRouter()
  const [detail, setDetail] = useState<DisputeDetail>(initialDetail)
  const [error, setError] = useState<string | null>(initialError)
  const [notice, setNotice] = useState<string | null>(null)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [includeEmail, setIncludeEmail] = useState(false)
  const [phone, setPhone] = useState("")
  const [removeTarget, setRemoveTarget] = useState<DisputeEvidenceItem | null>(null)
  const [decision, setDecision] = useState<"won" | "lost" | null>(null)
  const [decisionNote, setDecisionNote] = useState("")

  const summary = buildEvidenceSummary(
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
    { includeBuyerEmail: includeEmail },
  )

  async function refresh(): Promise<void> {
    const result = await getDisputeDetailAction({ disputeId: detail.id })

    if (result.ok) {
      setDetail(result.data)
    }
  }

  async function addNote(): Promise<void> {
    setBusy(true)
    setError(null)
    setNotice(null)

    const result = await addDisputeEvidenceAction({ disputeId: detail.id, kind: "note", body: note })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setNote("")
    setNotice("The note is saved on the dispute.")
    await refresh()
    router.refresh()
  }

  async function removeItem(): Promise<void> {
    if (removeTarget === null) {
      return
    }

    setBusy(true)

    const result = await removeDisputeEvidenceAction({ evidenceId: removeTarget.id })

    setBusy(false)
    setRemoveTarget(null)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setNotice("The item was removed. The audit trail keeps who removed it and when.")
    await refresh()
    router.refresh()
  }

  async function mark(status: "submitted" | "not_required" | "drafting"): Promise<void> {
    setBusy(true)
    setError(null)
    setNotice(null)

    const result = await setDisputeEvidenceStatusAction({ disputeId: detail.id, status })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setNotice(
      status === "submitted"
        ? "Recorded as submitted. Nobody will send it twice."
        : status === "not_required"
          ? "Recorded that this dispute needs no evidence."
          : "Back to drafting.",
    )
    await refresh()
    router.refresh()
  }

  async function sendToPaystack(): Promise<void> {
    setBusy(true)
    setError(null)
    setNotice(null)

    const result = await sendDisputeEvidenceAction({
      disputeId: detail.id,
      customerPhone: phone,
      includeBuyerEmail: includeEmail,
    })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setNotice("Paystack confirmed it holds the evidence.")
    await refresh()
    router.refresh()
  }

  async function submitDecision(): Promise<void> {
    if (decision === null) {
      return
    }

    setBusy(true)
    setError(null)

    const result = await decideDisputeAction({ orderId: detail.orderId, outcome: decision, note: decisionNote })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setNotice(
      decision === "won"
        ? "The dispute is marked won: the buyer keeps the order and the downloads come back."
        : "The dispute is marked lost: the buyer is refunded and the downloads stay revoked.",
    )
    setDecision(null)
    setDecisionNote("")
    await refresh()
    router.refresh()
  }

  const timeline = buildTimeline(detail)
  const canEditEvidence = detail.outcome === "open" && detail.evidenceStatus !== "submitted"

  return (
    <div className="space-y-6">
      <div aria-live="polite" className="space-y-1">
        {error === null ? null : <AlertLine message={error} />}
        {notice === null ? null : <p className="text-dense font-medium text-foreground">{notice}</p>}
      </div>

      <Section title="The dispute" description="What Paystack reported, and what our own records say.">
        <DetailList>
          <DetailRow label="Order">
            <Link
              href={`/transactions/orders/${detail.orderId}`}
              className="font-medium text-brand-600 underline underline-offset-2"
            >
              {detail.orderNumber}
            </Link>
          </DetailRow>
          <DetailRow label="Amount">
            <Money kobo={detail.amountKobo} />
          </DetailRow>
          <DetailRow label="Order status">{detail.orderStatus}</DetailRow>
          <DetailRow label="Product">{detail.productTitle ?? "Not recorded"}</DetailRow>
          <DetailRow label="Buyer">{detail.buyerEmail ?? detail.maskedEmail}</DetailRow>
          <DetailRow label="Deadline">
            <DeadlineChip dueAt={detail.dueAt} now={new Date(now)} />
          </DetailRow>
          <DetailRow label="Evidence">
            <StatusTag tone={evidenceTone(detail.evidenceStatus)}>{evidenceWords(detail.evidenceStatus)}</StatusTag>
          </DetailRow>
          {detail.paystackDisputeUrl === null ? null : (
            <DetailRow label="On Paystack">
              <a
                href={detail.paystackDisputeUrl}
                className="underline underline-offset-2"
                rel="noreferrer noopener"
                target="_blank"
              >
                Open dispute {detail.providerDisputeId} in the Paystack dashboard
              </a>
            </DetailRow>
          )}
        </DetailList>
      </Section>

      <Section title="What happened" description="Every step, with the time it happened in Lagos.">
        <ol className="space-y-3">
          {timeline.map((entry, index) => (
            <li key={`${entry.title}-${index}`} className="border-l-2 border-border pl-3">
              <p className="text-dense font-medium text-foreground">{entry.title}</p>
              <p className="text-dense text-text-muted">
                {entry.at === null ? "No time recorded" : formatLagosDateTime(entry.at)}
                {entry.detail === null ? "" : ` · ${entry.detail}`}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        title="Evidence"
        description="What we collected for this dispute. Ten items and 25 MB in total, per dispute."
      >
        {detail.evidence.length === 0 ? (
          <EmptyBlock
            title="Nothing collected yet"
            hint="A note about the order, or the generated summary, is usually enough."
          />
        ) : (
          <ul className="space-y-2">
            {detail.evidence.map((item) => (
              <li key={item.id} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-dense font-medium text-foreground">
                    {item.kind === "note" ? "Note" : item.kind === "file" ? "File" : "Summary"}
                  </span>
                  <StatusTag tone={scanTone(item.scanStatus)}>{scanWords(item.scanStatus)}</StatusTag>
                </div>
                {item.body === null ? null : (
                  <p className="mt-2 whitespace-pre-wrap text-dense text-text-muted">{item.body}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-dense text-text-muted">
                    {item.createdAt === null ? "No time recorded" : formatLagosDateTime(item.createdAt)}
                  </span>
                  {canEditEvidence ? (
                    <button type="button" className={BUTTON_SECONDARY} onClick={() => setRemoveTarget(item)}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}

        {canEditEvidence ? (
          <div className="mt-4 space-y-2">
            <label className={LABEL_CLASS} htmlFor="evidence-note">
              Add a note
            </label>
            <textarea
              id="evidence-note"
              className={`${INPUT_CLASS} min-h-24 py-2`}
              rows={4}
              maxLength={detail.limits.maxNoteChars}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <p className="text-dense text-text-muted">
              What this note says is sent to Paystack if you choose to send. Never write a card
              number, a password or a buyer&apos;s full address in it.
            </p>
            <button
              type="button"
              className={BUTTON_PRIMARY}
              onClick={() => void addNote()}
              disabled={busy || note.trim() === ""}
            >
              {busy ? "Saving" : "Save the note"}
            </button>
          </div>
        ) : null}

        <p className="mt-4 text-dense text-text-muted">
          File evidence is not switched on yet: the private bucket and the scanner are wired to
          product files, and reusing them for a dispute is a change this pass did not make. A note
          and the generated summary are what can be sent today.
        </p>
      </Section>

      <Section
        title="The summary"
        description="Built from our own records for this order: what was paid, what was delivered, and what happened since."
      >
        <div className="rounded-md border border-border bg-surface-muted p-3">
          <pre className="whitespace-pre-wrap break-words font-sans text-dense text-foreground">{summary}</pre>
        </div>

        <label className="mt-3 flex items-start gap-2 text-dense">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5"
            checked={includeEmail}
            onChange={(event) => setIncludeEmail(event.target.checked)}
          />
          <span>
            Include the buyer&apos;s email address. It stays out of the summary unless you tick this,
            and Paystack needs it to accept evidence.
          </span>
        </label>

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={BUTTON_SECONDARY} onClick={() => void copySummary(summary)}>
            Copy summary
          </button>
          <button type="button" className={BUTTON_SECONDARY} onClick={() => downloadSummary(summary, detail.orderNumber)}>
            Download summary (.txt)
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={() => void addEvidenceSummary(detail.id, summary, setBusy, setError, setNotice, refresh, router.refresh)}
            disabled={busy}
          >
            Save the summary on the dispute
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <label className={LABEL_CLASS} htmlFor="evidence-phone">
            Buyer&apos;s phone number (Paystack asks for it; we do not store it)
          </label>
          <input
            id="evidence-phone"
            className={INPUT_CLASS}
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="08012345678"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON_PRIMARY}
              onClick={() => void sendToPaystack()}
              disabled={busy || phone.trim().length < 7 || detail.evidenceStatus === "submitted"}
            >
              {busy ? "Sending" : "Send evidence to Paystack"}
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => void mark("submitted")}
              disabled={busy || detail.evidenceStatus === "submitted" || detail.evidence.length === 0}
            >
              I sent it on the Paystack dashboard
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => void mark("not_required")}
              disabled={busy || detail.outcome !== "open"}
            >
              This dispute needs no evidence
            </button>
          </div>
        </div>
      </Section>

      <Section
        title="What Paystack decided"
        description="The provider's outcome is recorded, never acted on. It is not a decision about the money."
      >
        {detail.providerResolution === null ? (
          <p className="text-dense text-text-muted">Paystack has not decided yet.</p>
        ) : (
          <DetailList>
            <DetailRow label="Paystack said">{detail.providerResolution}</DetailRow>
            <DetailRow label="When">
              {detail.providerResolvedAt === null ? "No time recorded" : formatLagosDateTime(detail.providerResolvedAt)}
            </DetailRow>
          </DetailList>
        )}
      </Section>

      <Section
        title="The decision"
        description="Only a person moves money here, through the same function the database has always used."
      >
        {detail.outcome !== "open" ? (
          <p className="text-dense text-text-muted">
            This dispute was decided {detail.resolvedAt === null ? "" : `on ${formatLagosDateTime(detail.resolvedAt)}`}:{" "}
            <strong>{detail.outcome}</strong>.
          </p>
        ) : canDecide ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON_PRIMARY} onClick={() => setDecision("won")}>
              Won
            </button>
            <button type="button" className={BUTTON_DANGER} onClick={() => setDecision("lost")}>
              Lost
            </button>
          </div>
        ) : (
          <p className="text-dense text-text-muted">
            You can see this dispute and add evidence. Only an admin or a finance member decides it.
          </p>
        )}
      </Section>

      <Dialog open={removeTarget !== null} onOpenChange={(open) => (open ? undefined : setRemoveTarget(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove this item?</DialogTitle>
            <DialogDescription>
              It leaves the dispute and the audit trail records who removed it. Nothing that was
              already sent to Paystack is affected.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON_DANGER} onClick={() => void removeItem()} disabled={busy}>
              {busy ? "Removing" : "Remove it"}
            </button>
            <button type="button" className={BUTTON_SECONDARY} onClick={() => setRemoveTarget(null)} disabled={busy}>
              Keep it
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={decision !== null} onOpenChange={(open) => (open ? undefined : setDecision(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{decision === "won" ? "Mark this dispute as won" : "Mark this dispute as lost"}</DialogTitle>
            <DialogDescription>
              {decision === "won"
                ? "The buyer keeps the order. Their downloads become available again and the vendor keeps the money. No refund is sent."
                : "The buyer is refunded. Their downloads stay revoked, the vendor's balance is reversed and the platform fee comes back off revenue. A refund is submitted to Paystack."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <p className="text-dense text-text-muted">
              Paystack said: <strong>{detail.providerResolution ?? "nothing recorded yet"}</strong>. You are the person
              who decides, and the note is what the next person reads.
            </p>
            <div>
              <label className={LABEL_CLASS} htmlFor="dispute-note">
                Why (at least 10 characters)
              </label>
              <textarea
                id="dispute-note"
                className={`${INPUT_CLASS} min-h-24 py-2`}
                value={decisionNote}
                onChange={(event) => setDecisionNote(event.target.value)}
                rows={4}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={decision === "lost" ? BUTTON_DANGER : BUTTON_PRIMARY}
                onClick={() => void submitDecision()}
                disabled={busy || decisionNote.trim().length < 10}
              >
                {busy ? "Saving" : decision === "won" ? "Confirm won" : "Confirm lost"}
              </button>
              <button type="button" className={BUTTON_SECONDARY} onClick={() => setDecision(null)} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

async function copySummary(summary: string): Promise<void> {
  if (typeof navigator === "undefined" || navigator.clipboard === undefined) {
    return
  }

  await navigator.clipboard.writeText(summary)
}

function downloadSummary(summary: string, orderNumber: string): void {
  const blob = new Blob([summary], { type: "text/plain;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")

  link.href = url
  link.download = `dispute-evidence-${orderNumber}.txt`
  link.click()
  URL.revokeObjectURL(url)
}

async function addEvidenceSummary(
  disputeId: string,
  summary: string,
  setBusy: (value: boolean) => void,
  setError: (value: string | null) => void,
  setNotice: (value: string | null) => void,
  refresh: () => Promise<void>,
  routerRefresh: () => void,
): Promise<void> {
  setBusy(true)
  setError(null)

  const result = await addDisputeEvidenceAction({ disputeId, kind: "summary", body: summary })

  setBusy(false)

  if (!result.ok) {
    setError(result.error)
    return
  }

  setNotice("The summary is saved on the dispute.")
  await refresh()
  routerRefresh()
}
