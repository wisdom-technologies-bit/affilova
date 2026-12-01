import { ChartFrame } from "@/components/ds/chart-frame"
import { formatCount } from "@/lib/affiliate/definitions"
import type { DailyPoint } from "@/lib/affiliate/read-types"
import { formatLagosDate } from "@/lib/catalog/format"

import { axisMaximum, barRects } from "./chart-geometry"

// Orders per day, as bars with rounded tops.
//
// The busiest day is the one the reader is looking for, so it is the one bar drawn
// in the dark green, and a flat chip above the plot says the same thing in words:
// "Most orders: 9 on 19 Nov 2026". The highlight is emphasis, not exaggeration:
// every bar keeps its true height against the same axis.
//
// Empty, loading and loaded all hold the same height, so the page does not jump
// when the numbers land.

const PLOT_HEIGHT = "h-40"

function day(value: string): string {
  return formatLagosDate(`${value}T12:00:00Z`)
}

function OrdersTable({ points }: { points: readonly DailyPoint[] }) {
  return (
    <table className="w-full border-collapse text-dense">
      <caption className="sr-only">Orders for each day in the range.</caption>
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
            Day
          </th>
          <th scope="col" className="py-1.5 text-right font-medium text-text-muted">
            Orders
          </th>
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.day} className="border-b border-border last:border-b-0">
            <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
              {day(point.day)}
            </th>
            <td className="tabular py-1.5 text-right text-foreground">
              {formatCount(point.orders)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function OrdersChart({ points }: { points: readonly DailyPoint[] }) {
  const title = "Orders per day"
  const subtitle = "Paid orders attributed to one of your links, day by day."

  if (points.length === 0) {
    return (
      <ChartFrame
        title={title}
        subtitle={subtitle}
        textAlternative="No orders to draw: this range has no days yet."
      >
        <div
          role="img"
          aria-label="No orders to draw in this range."
          className={`flex ${PLOT_HEIGHT} items-center justify-center rounded-lg bg-surface-subtle`}
        >
          <p className="text-dense text-text-muted">No days to draw in this range.</p>
        </div>
      </ChartFrame>
    )
  }

  const total = points.reduce((sum, point) => sum + point.orders, 0)
  const busiest = points.reduce((best, point) => (point.orders > best.orders ? point : best), points[0])
  const max = axisMaximum(points.map((point) => point.orders))
  const bars = barRects(
    points.map((point) => point.orders),
    max,
  )

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      textAlternative={`${formatCount(total)} orders over ${points.length} ${
        points.length === 1 ? "day" : "days"
      }. The most orders in one day was ${formatCount(busiest.orders)} on ${day(busiest.day)}.`}
      table={<OrdersTable points={points} />}
      actions={
        <span className="rounded-full bg-tint-blue-bg px-2.5 py-1 text-caption font-medium text-tint-blue-fg">
          {`Most orders: ${formatCount(busiest.orders)} on ${day(busiest.day)}`}
        </span>
      }
    >
      <div
        role="img"
        aria-label={`Orders per day: ${formatCount(total)} orders in total, at most ${formatCount(
          busiest.orders,
        )} on ${day(busiest.day)}.`}
        className={`relative ${PLOT_HEIGHT}`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
        >
          <line
            x1={0}
            x2={100}
            y1={100}
            y2={100}
            className="stroke-border"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />

          {bars.map((bar, index) => (
            <rect
              key={points[index].day}
              x={bar.x}
              y={bar.y}
              width={bar.width}
              height={Math.max(bar.height, points[index].orders === 0 ? 0 : 1.5)}
              rx={1.2}
              className={index === points.indexOf(busiest) ? "fill-brand-600" : "fill-brand-100"}
            />
          ))}
        </svg>
      </div>

      <div className="mt-2 flex justify-between text-caption text-text-subtle">
        <span>{day(points[0].day)}</span>
        <span>{day(points[points.length - 1].day)}</span>
      </div>
    </ChartFrame>
  )
}
