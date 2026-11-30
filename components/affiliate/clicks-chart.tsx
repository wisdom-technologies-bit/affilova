import type { DailyPoint } from "@/lib/affiliate/read-types"
import { formatCount } from "@/lib/affiliate/definitions"
import { formatNaira } from "@/lib/catalog/money"
import { formatLagosDate } from "@/lib/catalog/format"

// Clicks per day, drawn as a line.
//
// No chart library: the line is one SVG path and the tint under it is the same
// path closed to the baseline, filled flat at 12 percent of brand-500. That is a
// flat fill, not a gradient, and it is the only fill in the figure. Gridlines are
// horizontal hairlines; there is no vertical grid and no frame.
//
// Three things this figure keeps from the version it replaces:
//   * the figure carries a text alternative that states the range, the total and
//     the busiest day, so the shape is never the only place the numbers live;
//   * the daily table underneath lists every day, so a hover is never required to
//     read a value;
//   * nothing here is interactive in a way a keyboard has to discover. The
//     tooltips are decoration on hover, hidden from assistive technology, and the
//     numbers they show are the numbers in the table.

const CHART_HEIGHT = "h-44 sm:h-52"

/** A day's clicks as a point in a 100x100 box, top-left origin. */
function pointsFor(points: readonly DailyPoint[], max: number): { x: number; y: number }[] {
  return points.map((point, index) => ({
    x: points.length === 1 ? 50 : (index / (points.length - 1)) * 100,
    y: 100 - (point.clicks / max) * 100,
  }))
}

function pathFor(plotted: readonly { x: number; y: number }[]): string {
  return plotted.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ")
}

export function ClicksChart({
  points,
  title,
  subtitle,
  rangeLabel,
}: {
  points: readonly DailyPoint[]
  /** What the line is: "Clicks per day". */
  title: string
  /** One sentence saying what a click is. */
  subtitle?: string
  /** The days the line covers, already formatted. */
  rangeLabel: string
}) {
  if (points.length === 0) {
    return (
      <figure className="rounded-lg border border-border bg-background px-4 py-6">
        <figcaption className="text-h3 text-foreground">{title}</figcaption>
        <p className="mt-2 text-dense text-text-muted">No days to draw yet.</p>
      </figure>
    )
  }

  const total = points.reduce((sum, point) => sum + point.clicks, 0)
  const busiest = points.reduce((best, point) => (point.clicks > best.clicks ? point : best), points[0])
  const max = Math.max(1, busiest.clicks)
  const plotted = pointsFor(points, max)
  const line = pathFor(plotted)
  const area = `${line} L100 100 L0 100 Z`

  return (
    <figure className="rounded-lg border border-border bg-background p-4 sm:p-5">
      <figcaption>
        <h2 className="text-h3 text-foreground">{title}</h2>
        {subtitle === undefined ? null : (
          <p className="mt-1 text-small text-text-muted">{subtitle}</p>
        )}
        <p className="mt-1 text-caption text-text-subtle">{rangeLabel}</p>
      </figcaption>

      <div
        role="img"
        aria-label={`${title}: ${formatCount(total)} clicks over ${points.length} ${
          points.length === 1 ? "day" : "days"
        }, ${rangeLabel}. The busiest day was ${formatLagosDate(`${busiest.day}T12:00:00Z`)} with ${formatCount(
          busiest.clicks,
        )} clicks. The daily table below lists every day.`}
        className={`relative mt-4 ${CHART_HEIGHT}`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
        >
          {[0, 33.33, 66.66, 100].map((y) => (
            <line
              key={y}
              x1={0}
              x2={100}
              y1={y}
              y2={y}
              className="stroke-border"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}

          <path d={area} className="fill-brand-500 opacity-[0.12]" stroke="none" />
          <path
            d={line}
            fill="none"
            className="stroke-brand-600"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* One hover target per day. Decoration only: hidden from assistive
            technology, and every value it shows is in the table below. */}
        <div aria-hidden="true" className="absolute inset-0 flex">
          {points.map((point) => (
            <div key={point.day} className="group relative h-full flex-1">
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-max -translate-x-1/2 rounded-md bg-foreground px-2.5 py-2 text-caption text-background shadow-overlay group-hover:block">
                <p className="font-medium">{formatLagosDate(`${point.day}T12:00:00Z`)}</p>
                <dl className="mt-1 space-y-0.5">
                  <div className="flex justify-between gap-4">
                    <dt className="text-background/70">Clicks</dt>
                    <dd className="tabular">{formatCount(point.clicks)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-background/70">Unique clicks</dt>
                    <dd className="tabular">{formatCount(point.uniqueClicks)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-background/70">Orders</dt>
                    <dd className="tabular">{formatCount(point.orders)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-background/70">Commission</dt>
                    <dd className="tabular">{formatNaira(point.commissionKobo)}</dd>
                  </div>
                </dl>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-2 flex justify-between text-caption text-text-subtle">
        <span>{formatLagosDate(`${points[0].day}T12:00:00Z`)}</span>
        <span>{formatLagosDate(`${points[points.length - 1].day}T12:00:00Z`)}</span>
      </div>

      <p className="mt-2 text-caption text-text-subtle">
        Each point is one day. The busiest day had {formatCount(busiest.clicks)} clicks.
      </p>
    </figure>
  )
}
