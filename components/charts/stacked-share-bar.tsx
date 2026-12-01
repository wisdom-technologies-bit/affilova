import { formatNaira } from "@/lib/catalog/money"
import { CHART_PALETTE } from "@/lib/design/tokens"
import { cn } from "@/lib/utils"

import { stackedShareSegments } from "./derive"

// Where the money went: one bar, split into the parts of a total.
//
// The bar is a picture of the legend under it. Every part is named and its
// exact amount is printed, so the segments are never the only place a number
// lives and the colours are never the only difference between them: a reader in
// greyscale gets the same list.
//
// The shares are whole percents that add up to exactly 100 (see
// stackedShareSegments: floor, then hand the leftovers to the largest
// remainders). A part with no amount is not drawn at all, because a slice of
// nothing is not a slice; the caller says in words which parts are missing.
//
// The colours are the measured chart palette, which is the set of series
// colours the design system already uses for exactly this: telling four parts of
// one total apart.

export interface ShareBarPart {
  label: string
  amountKobo: number
}

export function StackedShareBar({
  parts,
  ariaLabel,
  className,
}: {
  parts: readonly ShareBarPart[]
  /** What the bar shows, in words with the amounts. */
  ariaLabel: string
  className?: string
}) {
  const segments = stackedShareSegments(parts)

  if (segments.length === 0) {
    return (
      <p className={cn("rounded-xl bg-surface-subtle px-3 py-6 text-center text-dense text-text-muted", className)}>
        Nothing to split in this range.
      </p>
    )
  }

  return (
    <div className={className}>
      <div role="img" aria-label={ariaLabel} className="flex h-3 w-full gap-[3px]">
        {segments.map((segment, index) => (
          <span
            key={segment.label}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${segment.percent}%`,
              backgroundColor: CHART_PALETTE[index % CHART_PALETTE.length].hex,
            }}
          />
        ))}
      </div>

      <ul className="mt-4 space-y-2">
        {segments.map((segment, index) => (
          <li key={segment.label} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: CHART_PALETTE[index % CHART_PALETTE.length].hex }}
            />
            <span className="min-w-0 flex-1 truncate text-caption text-text-muted">
              {segment.label}
            </span>
            <span className="tabular shrink-0 text-caption font-medium text-foreground">
              {formatNaira(segment.amountKobo)}
            </span>
            <span className="tabular w-8 shrink-0 text-right text-caption text-text-subtle">
              {segment.percent}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
