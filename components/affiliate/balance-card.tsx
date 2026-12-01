import { formatNaira } from "@/lib/catalog/money"
import type { Balance } from "@/lib/affiliate/read-types"

import { donutArcs, sharePercent } from "./chart-geometry"

// The balance card: available against pending, as a ring and as two numbers.
//
// The ring is decoration with a job. It shows, at a glance, how much of the money
// is already yours and how much is still inside the hold. It is never the only
// place the fact lives: both amounts are written beside it, each with its own
// word, and the legend repeats the split as a percentage. A person who cannot see
// the ring, or who is reading a screenshot in greyscale, gets the whole answer
// from the text.
//
// When both parts are zero there is nothing to divide, so the card draws a quiet
// ring and says "No balance yet" instead of an empty chart. That is the honest
// state of a new account, not an error.

const RADIUS = 42

export function BalanceCard({ balance, className }: { balance: Balance; className?: string }) {
  const available = Math.abs(balance.availableKobo)
  const pending = Math.abs(balance.pendingKobo)
  const total = available + pending
  const empty = total === 0
  const arcs = donutArcs([available, pending], RADIUS)

  return (
    <div
      className={`flex flex-col rounded-2xl border border-border bg-background p-4 shadow-card ${className ?? ""}`}
    >
      <p className="text-small font-medium text-text-muted">Balance</p>

      {/* The ring and the two amounts sit side by side when the column is wide
          enough and stack when it is not. Four KPI columns at 1024 leave this
          card about 170px, which is narrower than the ring plus a naira amount,
          so wrapping is the difference between a tidy card and 35px of overflow. */}
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-3 pt-3">
        <div className="relative h-[88px] w-[88px] shrink-0">
          <svg
            viewBox="0 0 100 100"
            role="img"
            aria-label={
              empty
                ? "Balance: no available or pending commission yet."
                : `Balance: ${formatNaira(available)} available and ${formatNaira(
                    pending,
                  )} pending. The ring shows the split.`
            }
            className="h-full w-full -rotate-90"
          >
            {/* The track: the quiet ring that is always there, so the card keeps
                its shape when one part is zero. */}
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

          {/* The centre says what the ring is, in words, at every width. */}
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
              Available
            </dt>
            <dd className="tabular text-dense font-medium text-foreground">
              {formatNaira(balance.availableKobo)}
              {empty ? null : (
                <span className="ml-1 text-caption font-normal text-text-subtle">
                  {sharePercent(available, total)}%
                </span>
              )}
            </dd>
          </div>

          <div>
            <dt className="flex items-center gap-1.5 text-caption text-text-muted">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-tint-amber-fg" />
              Pending
            </dt>
            <dd className="tabular text-dense font-medium text-foreground">
              {formatNaira(balance.pendingKobo)}
              {empty ? null : (
                <span className="ml-1 text-caption font-normal text-text-subtle">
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
