import { formatCount } from "@/lib/affiliate/definitions"
import { cn } from "@/lib/utils"

import { tintStep, weekdayPeak, type WeekdayTotal } from "./derive"

// Seven cells, Monday to Sunday, each with the total for that weekday.
//
// A weekday total is a sum of the days in the range that fell on it, worked out
// in Lagos time (see dayOfWeekTotals). It is a different cut of the same series
// the line above it draws, never a new query.
//
// The cell's tint follows the value, and the value is always printed: the tint is
// a second signal, so the strip reads in greyscale, in a screenshot and to a
// screen reader, which is told each weekday and its total in the table.
//
// Seven cells at 390px are about 40px wide each, which is why the label is three
// letters and the number is the one thing that gets the full width.

/** Five tint steps, all of them light enough for body text at 4.5:1. */
const TINT: Readonly<Record<0 | 1 | 2 | 3 | 4, string>> = {
  0: "bg-surface-muted",
  1: "bg-brand-50",
  2: "bg-brand-100",
  3: "bg-brand-200",
  4: "bg-brand-300",
}

export function DayOfWeekStrip({
  totals,
  valueLabel,
  className,
}: {
  totals: readonly WeekdayTotal[]
  /** What the number is, for the accessible name: "clicks". */
  valueLabel: string
  className?: string
}) {
  const peak = weekdayPeak(totals)
  const busiest = totals.reduce(
    (best, entry) => (entry.total > best.total ? entry : best),
    totals[0],
  )

  // The card's accessible name, built from the seven totals it draws.
  const label = totals
    .map((entry) => `${entry.label}: ${formatCount(entry.total)} ${valueLabel}`)
    .join(", ")

  return (
    <div className={className}>
      <ol role="img" aria-label={label} className="grid grid-cols-7 gap-1.5">
        {totals.map((entry) => (
          <li
            key={entry.weekday}
            className={cn(
              "flex min-w-0 flex-col items-center justify-center rounded-xl px-0.5 py-2",
              TINT[tintStep(entry.total, peak)],
            )}
          >
            <span className="text-caption text-text-muted">{entry.short}</span>
            <span className="tabular text-dense font-medium text-foreground">
              {formatCount(entry.total)}
            </span>
            <span className="sr-only">
              {`${entry.label}: ${formatCount(entry.total)} ${valueLabel}`}
            </span>
          </li>
        ))}
      </ol>

      <p className="mt-3 text-caption text-text-subtle">
        {peak === 1 && totals.every((entry) => entry.total === 0)
          ? "No days to compare yet."
          : `${busiest.label} carried the most, at ${formatCount(busiest.total)} ${valueLabel}.`}
      </p>
    </div>
  )
}
