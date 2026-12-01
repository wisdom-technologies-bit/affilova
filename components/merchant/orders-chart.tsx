import { ChartFrame } from "@/components/ds/chart-frame"
import { InteractiveChart } from "@/components/charts/interactive-chart"
import { countWithNoun } from "@/components/charts/derive"
import { formatCount } from "@/lib/affiliate/definitions"
import { formatLagosDate } from "@/lib/catalog/format"
import type { VendorDailyPoint } from "@/lib/merchant/types"

// Orders per day, as bars, beside the money chart.
//
// The series is the one the money chart is not showing: gross sales answers "how
// much", orders answer "how many", and the two together are the shape of the
// range. The busiest day keeps the accent colour and is named in the chip, so the
// highlight is emphasis rather than a second claim.
//
// The daily numbers live in the money chart's disclosure beside this card; this
// one carries a text alternative and a table of its own so it is never a picture
// with no numbers in it.

const PLOT_HEIGHT = "h-40"

function day(value: string): string {
  return formatLagosDate(`${value}T12:00:00Z`)
}

function OrdersTable({ points }: { points: readonly VendorDailyPoint[] }) {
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
            <td className="tabular py-1.5 text-right text-foreground">{point.orders}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function VendorOrdersChart({ points }: { points: readonly VendorDailyPoint[] }) {
  const title = "Orders per day"
  const subtitle = "How many orders came in, day by day."

  if (points.length === 0) {
    return (
      <ChartFrame
        title={title}
        subtitle={subtitle}
        textAlternative="No orders in this range, so there is no day to draw."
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
  const busiest = points.reduce(
    (best, point) => (point.orders > best.orders ? point : best),
    points[0],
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
      <InteractiveChart
        days={points.map((point) => point.day)}
        series={[{ name: "Orders", kind: "count", values: points.map((point) => point.orders) }]}
        variant="bars"
        heightClass={PLOT_HEIGHT}
        emphasizeIndex={points.indexOf(busiest)}
        peakText={countWithNoun(busiest.orders, "order")}
        label={`${title}: ${formatCount(total)} orders over ${points.length} ${
          points.length === 1 ? "day" : "days"
        }, at most ${formatCount(busiest.orders)} on ${day(busiest.day)}.`}
      />
    </ChartFrame>
  )
}
