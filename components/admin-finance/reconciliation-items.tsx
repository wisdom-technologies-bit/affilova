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
  getReconciliationOverviewAction,
  listReconciliationItemsAction,
  resolveReconciliationItemAction,
} from "@/lib/admin/dispute-actions"
import type {
  Page,
  ReconciliationItemRow,
  ReconciliationOverview,
  ReconciliationRunSummary,
} from "@/lib/admin/screen-types"
import { formatLagosDateTime } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"

import {
  AlertLine,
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

// The reconciliation screen: the latest run, the history and every mismatch a
// person has to close.
//
// It flags and it explains. Nothing on this screen posts, edits or deletes a
// ledger entry, an order or a refund: the only write is a note on an item.

const KINDS: readonly { key: string; label: string }[] = [
  { key: "paid_at_paystack_not_here", label: "Paid at Paystack, not here" },
  { key: "paid_here_absent_at_paystack", label: "Paid here, absent at Paystack" },
  { key: "amount_differs", label: "Amount differs" },
  { key: "currency_differs", label: "Currency differs" },
  { key: "duplicate_reference", label: "Duplicate reference" },
  { key: "refund_not_at_paystack", label: "Refund not at Paystack" },
  { key: "settlement_total", label: "Settlement total" },
]

export function kindLabel(kind: string): string {
  return KINDS.find((entry) => entry.key === kind)?.label ?? kind
}

/** What to do about one kind, in one sentence. The long version is in the docs. */
export function kindAdvice(kind: string): string {
  switch (kind) {
    case "paid_at_paystack_not_here":
      return "Paystack took the money and we have no paid order for it. Check the reference in the dashboard; if the buyer paid, the order is stuck and needs the paid path."
    case "paid_here_absent_at_paystack":
      return "We say the order is paid and Paystack lists no successful payment. Usually a wrong reference in the database."
    case "amount_differs":
      return "Both sides have the reference and the amounts disagree. Compare the order total with the transaction."
    case "currency_differs":
      return "The currencies disagree, which should be impossible while orders are naira only. Treat it as a data bug."
    case "duplicate_reference":
      return "Paystack lists the reference more than once. The buyer may have been charged twice."
    case "refund_not_at_paystack":
      return "We recorded a refund and Paystack does not show it. Check the refund's status before retrying anything."
    case "settlement_total":
      return "The settled total does not match what our records expect for the day."
    default:
      return "Read the two amounts and decide."
  }
}

function differenceTone(kobo: bigint): Tone {
  if (kobo === BigInt(0)) return "positive"
  return kobo > BigInt(0) ? "warning" : "danger"
}

function differenceWords(kobo: bigint): string {
  if (kobo === BigInt(0)) return "The balances agree"
  return kobo > BigInt(0) ? `Paystack holds ${formatNaira(kobo)} more` : `Paystack holds ${formatNaira(-kobo)} less`
}

function runDay(run: ReconciliationRunSummary): string {
  if (run.runDate !== null) return run.runDate
  if (run.runAt === null) return "No date recorded"
  return run.runAt.slice(0, 10)
}

export function ReconciliationItemsView({
  initialOverview,
  initialItems,
  initialError = null,
}: {
  initialOverview: ReconciliationOverview
  initialItems: Page<ReconciliationItemRow>
  initialError?: string | null
}) {
  const router = useRouter()
  const [overview, setOverview] = useState(initialOverview)
  const [items, setItems] = useState(initialItems)
  const [status, setStatus] = useState<"open" | "resolved" | "all">("open")
  const [kind, setKind] = useState<string>("")
  const [error, setError] = useState<string | null>(initialError)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState<ReconciliationItemRow | null>(null)
  const [resolving, setResolving] = useState<ReconciliationItemRow | null>(null)
  const [note, setNote] = useState("")

  async function load(next: { status?: typeof status; kind?: string }): Promise<void> {
    const nextStatus = next.status ?? status
    const nextKind = next.kind ?? kind

    setBusy(true)
    setError(null)

    const [page, fresh] = await Promise.all([
      listReconciliationItemsAction({
        status: nextStatus === "all" ? undefined : nextStatus,
        kind: nextKind === "" ? undefined : nextKind,
      }),
      getReconciliationOverviewAction({ limit: 30 }),
    ])

    setBusy(false)

    if (!page.ok) {
      setError(page.error)
      return
    }

    setItems(page.data)

    if (fresh.ok) {
      setOverview(fresh.data)
    }
  }

  async function more(): Promise<void> {
    if (items.nextCursor === null) {
      return
    }

    setBusy(true)

    const page = await listReconciliationItemsAction({
      status: status === "all" ? undefined : status,
      kind: kind === "" ? undefined : kind,
      cursor: items.nextCursor,
    })

    setBusy(false)

    if (!page.ok) {
      setError(page.error)
      return
    }

    setItems({ ...page.data, rows: [...items.rows, ...page.data.rows] })
  }

  async function resolve(): Promise<void> {
    if (resolving === null) {
      return
    }

    setBusy(true)
    setError(null)

    const result = await resolveReconciliationItemAction({ itemId: resolving.id, note })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setNotice("The item is closed with your note. Nothing was changed in the ledger.")
    setResolving(null)
    setNote("")
    await load({})
    router.refresh()
  }

  const latest = overview.latest

  return (
    <div className="space-y-6">
      <div aria-live="polite" className="space-y-1">
        {error === null ? null : <AlertLine message={error} />}
        {notice === null ? null : <p className="text-dense font-medium text-foreground">{notice}</p>}
      </div>

      <Section
        title="The latest run"
        description="What Paystack held against what our ledger says it should, for one Lagos day."
      >
        {latest === null ? (
          <EmptyBlock
            title="No run recorded yet"
            hint="The daily job writes one when it runs. Until then there is nothing to compare."
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <StatusTag tone={differenceTone(latest.diffKobo)}>{differenceWords(latest.diffKobo)}</StatusTag>
              <StatusTag tone={latest.mismatchesFound === 0 ? "positive" : "warning"}>
                {latest.mismatchesFound === 0
                  ? "No mismatches"
                  : `${latest.mismatchesFound} ${latest.mismatchesFound === 1 ? "mismatch" : "mismatches"}`}
              </StatusTag>
              <StatusTag tone={overview.counts.open === 0 ? "neutral" : "danger"}>
                {overview.counts.open === 0
                  ? "Nothing open"
                  : `${overview.counts.open} still open`}
              </StatusTag>
            </div>

            <DetailList>
              <DetailRow label="Day">{runDay(latest)}</DetailRow>
              <DetailRow label="Difference">
                {latest.diffKobo === BigInt(0) ? "None" : formatNaira(latest.diffKobo)}
              </DetailRow>
              <DetailRow label="Transactions checked">{latest.transactionsChecked}</DetailRow>
              <DetailRow label="Mismatches found">{latest.mismatchesFound}</DetailRow>
              <DetailRow label="Ran at">
                {latest.runAt === null ? "No time recorded" : formatLagosDateTime(latest.runAt)}
              </DetailRow>
            </DetailList>
          </div>
        )}
      </Section>

      <Section
        title="The last 30 runs"
        description="The difference each run found. A table, so it reads the same to a screen reader and a spreadsheet."
      >
        {overview.runs.length === 0 ? (
          <EmptyBlock title="No history yet" hint="Each run adds one row." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-dense">
              <caption className="sr-only">The last 30 reconciliation runs, newest first</caption>
              <thead>
                <tr className="text-left text-text-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Day
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    Difference
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    Checked
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Mismatches
                  </th>
                </tr>
              </thead>
              <tbody>
                {overview.runs.map((run) => (
                  <tr key={run.id} className="border-t border-border">
                    <td className="py-2 pr-4">{runDay(run)}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {run.diffKobo === BigInt(0) ? "None" : formatNaira(run.diffKobo)}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">{run.transactionsChecked}</td>
                    <td className="py-2 text-right tabular-nums">{run.mismatchesFound}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title="What does not agree"
        description="Every item stays open until a person closes it with a note."
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter the items">
          {(["open", "resolved", "all"] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              aria-pressed={status === entry}
              className={
                status === entry
                  ? "inline-flex min-h-11 items-center rounded-md bg-brand-ink px-4 text-sm font-semibold text-white"
                  : "inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm font-semibold text-brand-ink"
              }
              disabled={busy}
              onClick={() => {
                setStatus(entry)
                void load({ status: entry })
              }}
            >
              {entry === "open" ? "Open" : entry === "resolved" ? "Resolved" : "All"}
            </button>
          ))}
        </div>

        <div className="mt-3 max-w-sm">
          <label className={LABEL_CLASS} htmlFor="item-kind">
            Kind
          </label>
          <select
            id="item-kind"
            className={INPUT_CLASS}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value)
              void load({ kind: event.target.value })
            }}
            disabled={busy}
          >
            <option value="">Every kind</option>
            {KINDS.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}
              </option>
            ))}
          </select>
        </div>

        {items.rows.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              title={status === "open" ? "Nothing is open" : "Nothing matches that filter"}
              hint="A day that agrees with Paystack leaves no items at all."
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-dense">
              <caption className="sr-only">Reconciliation items</caption>
              <thead>
                <tr className="text-left text-text-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Kind
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Reference
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    Expected
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    At Paystack
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Status
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.rows.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="py-2 pr-4">{kindLabel(row.kind)}</td>
                    <td className="py-2 pr-4">
                      {row.orderId === null ? (
                        row.reference
                      ) : (
                        <Link
                          href={`/transactions/orders/${row.orderId}`}
                          className="underline underline-offset-2"
                        >
                          {row.reference}
                        </Link>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-right">
                      <Money kobo={row.expectedKobo} />
                    </td>
                    <td className="py-2 pr-4 text-right">
                      <Money kobo={row.actualKobo} />
                    </td>
                    <td className="py-2 pr-4">
                      <StatusTag tone={row.status === "open" ? "danger" : "positive"}>
                        {row.status === "open" ? "Open" : "Resolved"}
                      </StatusTag>
                    </td>
                    <td className="py-2 text-right">
                      <button type="button" className={BUTTON_SECONDARY} onClick={() => setDetail(row)}>
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {items.nextCursor === null ? null : (
          <div className="mt-4 flex justify-center">
            <button type="button" className={BUTTON_SECONDARY} onClick={() => void more()} disabled={busy}>
              {busy ? "Loading" : "Load more"}
            </button>
          </div>
        )}
      </Section>

      <Dialog open={detail !== null} onOpenChange={(open) => (open ? undefined : setDetail(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{detail === null ? "Item" : kindLabel(detail.kind)}</DialogTitle>
            <DialogDescription>
              {detail === null ? "" : kindAdvice(detail.kind)}
            </DialogDescription>
          </DialogHeader>

          {detail === null ? null : (
            <div className="space-y-3">
              <DetailList>
                <DetailRow label="Day">{detail.runDate}</DetailRow>
                <DetailRow label="Reference">{detail.reference}</DetailRow>
                <DetailRow label="Expected">
                  <Money kobo={detail.expectedKobo} />
                </DetailRow>
                <DetailRow label="At Paystack">
                  <Money kobo={detail.actualKobo} />
                </DetailRow>
                <DetailRow label="Order">
                  {detail.orderNumber ?? "No order matches this reference"}
                </DetailRow>
                <DetailRow label="Status">{detail.status === "open" ? "Open" : "Resolved"}</DetailRow>
                {detail.note === null ? null : <DetailRow label="Note">{detail.note}</DetailRow>}
                {detail.resolvedAt === null ? null : (
                  <DetailRow label="Closed">{formatLagosDateTime(detail.resolvedAt)}</DetailRow>
                )}
              </DetailList>

              <div className="flex flex-wrap gap-2">
                {detail.status === "open" ? (
                  <button
                    type="button"
                    className={BUTTON_PRIMARY}
                    onClick={() => {
                      setResolving(detail)
                      setDetail(null)
                      setNote("")
                    }}
                  >
                    Mark as resolved
                  </button>
                ) : null}
                <button type="button" className={BUTTON_SECONDARY} onClick={() => setDetail(null)}>
                  Close
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={resolving !== null} onOpenChange={(open) => (open ? undefined : setResolving(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close this item</DialogTitle>
            <DialogDescription>
              The note is required: it is what the next person reads instead of redoing the work.
              Nothing in the ledger, the order or the refund changes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="resolve-note">
                What you found (at least five characters)
              </label>
              <textarea
                id="resolve-note"
                className={`${INPUT_CLASS} min-h-24 py-2`}
                rows={4}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={BUTTON_PRIMARY}
                onClick={() => void resolve()}
                disabled={busy || note.trim().length < 5}
              >
                {busy ? "Closing" : "Close the item"}
              </button>
              <button type="button" className={BUTTON_SECONDARY} onClick={() => setResolving(null)} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
