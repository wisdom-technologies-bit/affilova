import { ChartFrame } from "@/components/ds/chart-frame"
import { formatCount } from "@/lib/affiliate/definitions"
import type { DailyPoint } from "@/lib/affiliate/read-types"
import { formatLagosDate } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"
import { GRADIENT } from "@/lib/design/tokens"

import { areaPath, niceMaximum, plot, smoothPath } from "./chart-geometry"

// Clicks per day, as two smooth lines: every click, and the unique ones.
//
// The shape is plain SVG, drawn on the server. There is no chart library and no
// client JavaScript, which matters twice: the review screenshots are static HTML
// and a client-only chart would be an empty box in them, and the first-load
// weight rule in docs/icons.md has no room for one.
//
// The fill under the clicks line is the `chartFill` gradient token, and it is
// built from that token rather than written here: the stops, their alpha and
// their order are read from lib/design/tokens.ts, so the SVG and the CSS custom
// property cannot drift apart.
//
// What the figure keeps:
//   * an aria-label that states the total, the busiest day and the range, so the
//     shape is never the only place the numbers live;
//   * a real table in the disclosure, so a keyboard and a screen reader reach
//     every day without a hover;
//   * hover tooltips that are decoration: they are hidden from assistive
//     technology and show numbers that are in the table;
//   * the same height when the range is empty, so nothing on the page moves.

const PLOT_HEIGHT = "h-52"

function day(value: string): string {
  return formatLagosDate(`${value}T12:00:00Z`)
}

/** The days and values as a table, for the disclosure. */
function ClicksTable({ points }: { points: readonly DailyPoint[] }) {
  return (
    <table className="w-full border-collapse text-dense">
      <caption className="sr-only">Clicks and unique clicks for each day in the range.</caption>
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
            Day
          </th>
          <th scope="col" className="py-1.5 pr-3 text-right font-medium text-text-muted">
            Clicks
          </th>
          <th scope="col" className="py-1.5 text-right font-medium text-text-muted">
            Unique clicks
          </th>
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.day} className="border-b border-border last:border-b-0">
            <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
              {day(point.day)}
            </th>
            <td className="tabular py-1.5 pr-3 text-right text-foreground">
              {formatCount(point.clicks)}
            </td>
            <td className="tabular py-1.5 text-right text-foreground">
              {formatCount(point.uniqueClicks)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function ClicksChart({
  points,
  rangeLabel,
}: {
  points: readonly DailyPoint[]
  /** The days the line covers, already formatted. */
  rangeLabel: string
}) {
  const title = "Clicks per day"
  const subtitle = "Every human visit through one of your links, day by day."

  if (points.length === 0) {
    return (
      <ChartFrame
        title={title}
        subtitle={subtitle}
        textAlternative={`No clicks were recorded between ${rangeLabel}.`}
      >
        <div
          role="img"
          aria-label={`No clicks recorded between ${rangeLabel}.`}
          className={`flex ${PLOT_HEIGHT} items-center justify-center rounded-lg bg-surface-subtle`}
        >
          <p className="text-dense text-text-muted">No days to draw in this range.</p>
        </div>
      </ChartFrame>
    )
  }

  const total = points.reduce((sum, point) => sum + point.clicks, 0)
  const totalUnique = points.reduce((sum, point) => sum + point.uniqueClicks, 0)
  const busiest = points.reduce((best, point) => (point.clicks > best.clicks ? point : best), points[0])
  const max = niceMaximum(points.map((point) => point.clicks))
  const clickPath = plot(
    points.map((point) => point.clicks),
    max,
  )
  const uniquePath = plot(
    points.map((point) => point.uniqueClicks),
    max,
  )

  const gradientId = "clicks-fill"

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      series={["Clicks", "Unique clicks"]}
      textAlternative={`${formatCount(total)} clicks and ${formatCount(
        totalUnique,
      )} unique clicks over ${points.length} ${
        points.length === 1 ? "day" : "days"
      }, ${rangeLabel}. The busiest day was ${day(busiest.day)} with ${formatCount(
        busiest.clicks,
      )} clicks.`}
      table={<ClicksTable points={points} />}
      actions={
        <span className="rounded-full bg-tint-green-bg px-2.5 py-1 text-caption font-medium text-tint-green-fg">
          {`Peak ${formatCount(busiest.clicks)} on ${day(busiest.day)}`}
        </span>
      }
    >
      <div className="flex gap-2">
        {/* The scale, in text beside the plot rather than inside it: the SVG is
            stretched horizontally, and a label inside it would stretch too. */}
        <div
          aria-hidden="true"
          className={`flex ${PLOT_HEIGHT} w-10 shrink-0 flex-col justify-between py-0.5 text-right text-caption text-text-subtle`}
        >
          <span>{formatCount(max)}</span>
          <span>{formatCount(Math.round(max / 2))}</span>
          <span>0</span>
        </div>

        <div
          role="img"
          aria-label={`${title}: ${formatCount(total)} clicks over ${points.length} ${
            points.length === 1 ? "day" : "days"
          }, ${rangeLabel}. The busiest day was ${day(busiest.day)} with ${formatCount(
            busiest.clicks,
          )} clicks.`}
          className={`relative min-w-0 flex-1 ${PLOT_HEIGHT}`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              {/* Built from the token, never written by hand. */}
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                {GRADIENT.chartFill.stops.map((stop, index) => (
                  <stop
                    key={index}
                    offset={stop.at}
                    style={{ stopColor: `hsl(var(${stop.colour.cssVar}))`, stopOpacity: stop.alpha }}
                  />
                ))}
              </linearGradient>
            </defs>

            {[0, 50, 100].map((y) => (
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

            <path
              d={areaPath(clickPath)}
              fill={`url(#${gradientId})`}
              stroke="none"
              className="motion-safe:animate-none"
            />
            <path
              d={smoothPath(uniquePath)}
              fill="none"
              className="stroke-chart-2"
              strokeWidth={2}
              strokeDasharray="6 3"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={smoothPath(clickPath)}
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
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-max -translate-x-1/2 rounded-lg bg-foreground px-2.5 py-2 text-caption text-background shadow-overlay group-hover:block">
                  <p className="font-medium">{day(point.day)}</p>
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
      </div>

      <div className="mt-2 flex justify-between pl-12 text-caption text-text-subtle">
        <span>{day(points[0].day)}</span>
        <span>{day(points[points.length - 1].day)}</span>
      </div>
    </ChartFrame>
  )
}
