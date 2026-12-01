import { donutArcs, sharePercent } from "@/components/affiliate/chart-geometry"
import { formatNaira } from "@/lib/catalog/money"
import { VENDOR_METRICS } from "@/lib/merchant/definitions"

// The merchant's balance: what is already theirs against what is still inside the
// hold, as a ring and as two amounts.
//
// It is the same idea as the affiliate balance card, and deliberately the same
// shape: the ring shows the split at a glance, and both amounts are written
// beside it with their own words and their share of the total, so the ring is
// never the only place the fact lives. A person reading a screenshot in
// greyscale, or with a screen reader, gets the whole answer from the text.
//
// The words are the merchant's own metric names ("Available balance", "Pending
// balance") rather than the shorter affiliate ones, because a vendor reading this
// page has just met those two words in the definitions list.
//
// When both parts are zero there is nothing to divide, so the card draws the
// quiet track and says "No balance yet" rather than an empty chart. That is the
// honest state of a new account, not an error.

const RADIUS = 42

export function VendorBalanceCard({
  availableKobo,
  pendingKobo,
  className,
}: {
  availableKobo: number
  pendingKobo: number
  className?: string
}) {
  const available = Math.abs(availableKobo)
  const pending = Math.abs(pendingKobo)
  const total = available + pending
  const empty = total === 0
  const arcs = donutArcs([available, pending], RADIUS)

  return (
    <div
      className={`flex flex-col rounded-2xl border border-border bg-background p-4 shadow-card ${className ?? ""}`}
    >
      <p className="text-small font-medium text-text-muted">Balance</p>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-3 pt-3">
        <div className="relative h-[88px] w-[88px] shrink-0">
          <svg
            viewBox="0 0 100 100"
            role="img"
            aria-label={
              empty
                ? "Balance: nothing available and nothing pending yet."
                : `Balance: ${formatNaira(available)} available and ${formatNaira(
                    pending,
                  )} pending. The ring shows the split.`
            }
            className="h-full w-full -rotate-90"
          >
            <circle
              cx={50}
              cy={50}
              r={RADIUS}
              fill="none"
              strokeWidth={12}
              className="stroke-surface-muted"
            />

            {arcs.map((arc, index) => (
              <circle
                key={index}
                cx={50}
                cy={50}
                r={RADIUS}
                fill="none"
                strokeWidth={12}
                strokeLinecap="butt"
                strokeDasharray={arc.dash}
                strokeDashoffset={arc.offset}
                className={index === 0 ? "stroke-brand-600" : "stroke-tint-amber-fg"}
              />
            ))}
          </svg>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-caption text-text-subtle">Total</span>
            <span className="tabular text-small font-medium text-foreground">
              {empty ? "None" : formatNaira(total)}
            </span>
          </div>
        </div>

        <dl className="min-w-0 flex-1 basis-28 space-y-2">
          <div>
            <dt className="flex items-center gap-1.5 text-caption text-text-muted">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-brand-600" />
              {VENDOR_METRICS.available.label}
            </dt>
            <dd className="flex items-baseline justify-between gap-2">
              <span className="tabular text-dense font-medium text-foreground">
                {formatNaira(availableKobo)}
              </span>
              {empty ? null : (
                <span className="tabular text-caption text-text-subtle">
                  {sharePercent(available, total)}%
                </span>
              )}
            </dd>
          </div>

          <div>
            <dt className="flex items-center gap-1.5 text-caption text-text-muted">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-tint-amber-fg" />
              {VENDOR_METRICS.pending.label}
            </dt>
            <dd className="flex items-baseline justify-between gap-2">
              <span className="tabular text-dense font-medium text-foreground">
                {formatNaira(pendingKobo)}
              </span>
              {empty ? null : (
                <span className="tabular text-caption text-text-subtle">
                  {sharePercent(pending, total)}%
                </span>
              )}
            </dd>
          </div>
        </dl>
      </div>

      {empty ? <p className="mt-3 text-caption text-text-subtle">No balance yet</p> : null}
    </div>
  )
}
