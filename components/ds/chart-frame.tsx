import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { CHART_PALETTE } from "@/lib/design/tokens"

// The frame around a chart: the title, one sentence of subtitle, the legend, and
// a disclosure holding the same numbers as a real table.
//
// A chart is a picture of a table. Everyone who cannot see it is owed the same
// fact, so the frame requires:
//   * a title, drawn as the panel's h3;
//   * a text alternative: one or two sentences with the actual numbers, not "a
//     chart of clicks". It is read by a screen reader and visible to everyone in
//     a disclosure, because a sighted reader on a phone often wants it too;
//   * a table, where the chart has rows: the same numbers, in a caption'd table
//     with scoped headers, so a keyboard and a screen reader reach every value
//     without a hover;
//   * a legend in words, drawn from the same series names as the chart, with the
//     marker shape and dash pattern each series uses. Hue is never the only
//     difference between two lines.
//
// The chart itself is passed as children and owns its own markup, including its
// aria-label. The frame owns the height, so a chart that is loading, loaded or
// empty occupies the same box and nothing on the page moves.

export interface ChartFrameProps {
  /** What the chart is: "Clicks per day". Rendered as the h3. */
  title: string
  /** One sentence saying what the chart shows. */
  subtitle?: string
  /** The numbers in words. Required: a chart without one is a decoration. */
  textAlternative: string
  /** The series names, in the order the chart draws them. */
  series?: readonly string[]
  /** The action for the chart, such as a chip stating the busiest day. */
  actions?: ReactNode
  /** The same numbers as a table. Required wherever the chart has rows. */
  table?: ReactNode
  /** The chart itself. */
  children: ReactNode
  className?: string
}

export function ChartFrame({
  title,
  subtitle,
  textAlternative,
  series = [],
  actions,
  table,
  children,
  className,
}: ChartFrameProps) {
  return (
    <figure
      className={cn(
        "flex flex-col rounded-2xl border border-border bg-background p-4 shadow-card sm:p-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-h3 text-foreground">{title}</h3>
          {subtitle === undefined ? null : (
            <p className="mt-1 text-small text-text-muted">{subtitle}</p>
          )}
        </div>
        {actions === undefined ? null : <div className="flex items-center gap-2">{actions}</div>}
      </div>

      {series.length === 0 ? null : (
        <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          {series.map((name, index) => {
            const palette = CHART_PALETTE[index % CHART_PALETTE.length]

            return (
              <li key={name} className="flex items-center gap-1.5 text-caption text-text-muted">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 8"
                  className="h-2 w-4 shrink-0"
                  style={{ color: palette.hex }}
                >
                  <line
                    x1="0"
                    y1="4"
                    x2="16"
                    y2="4"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray={palette.dash === "none" ? undefined : palette.dash}
                  />
                  <circle cx="8" cy="4" r="2.5" fill="currentColor" />
                </svg>
                {name}
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-3 flex-1">{children}</div>

      <figcaption className="mt-3 border-t border-border pt-2">
        <details>
          <summary className="focus-ring inline-flex min-h-control-sm cursor-pointer items-center rounded-sm text-small font-medium text-text-muted">
            {table === undefined ? "The numbers in words" : "View as table"}
          </summary>
          {table === undefined ? null : <div className="mt-2 overflow-x-auto">{table}</div>}
          <p className="mt-2 max-w-reading text-dense text-text-muted">{textAlternative}</p>
        </details>
      </figcaption>
    </figure>
  )
}
