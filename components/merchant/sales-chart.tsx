import { ChartFrame } from "@/components/ds/chart-frame"
import { InteractiveChart } from "@/components/charts/interactive-chart"
import { formatLagosDate } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"
import type { VendorDailyPoint } from "@/lib/merchant/types"

// Gross sales per day, as an area on the shared interactive layer.
//
// The shape is the same plot the affiliate charts use: a labelled naira axis, a
// crosshair that snaps to the day under the pointer, a marker on that day and one
// dark tooltip. The fill is the `chartFill` gradient token, read from
// lib/design/tokens.ts rather than written here.
//
// The daily numbers are not a second screen: they are the chart's own table, in
// the disclosure the frame already provides, so the same figures are reachable
// with a keyboard and a screen reader without a hover.
//
// Empty, loading and loaded all hold the same height, so the page does not move
// when the numbers land.

const PLOT_HEIGHT = "h-56"

function day(value: string): string {
  return formatLagosDate(`${value}T12:00:00Z`)
}

/** The days, orders and money as a table, for the disclosure. */
function DailyTable({ points }: { points: readonly VendorDailyPoint[] }) {
  return (
    <table className="w-full border-collapse text-dense">
      <caption className="sr-only">Every day in the range, with orders and money.</caption>
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
            Day
          </th>
          <th scope="col" className="py-1.5 pr-3 text-right font-medium text-text-muted">
            Orders
          </th>
          <th scope="col" className="py-1.5 pr-3 text-right font-medium text-text-muted">
            Gross sales
          </th>
          <th scope="col" className="py-1.5 text-right font-medium text-text-muted">
            Your earnings
          </th>
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.day} className="border-b border-border last:border-b-0">
            <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
              {day(point.day)}
            </th>
            <td className="tabular py-1.5 pr-3 text-right text-foreground">{point.orders}</td>
            <td className="tabular py-1.5 pr-3 text-right text-foreground">
              {formatNaira(point.grossKobo)}
            </td>
            <td className="tabular py-1.5 text-right text-foreground">
              {formatNaira(point.vendorNetKobo)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function VendorSalesChart({
  points,
  title,
}: {
  points: readonly VendorDailyPoint[]
  title: string
}) {
  const subtitle = "What buyers paid for your products, day by day."

  if (points.length === 0) {
    return (
      <ChartFrame
        title={title}
        subtitle={subtitle}
        textAlternative="No sales in this range, so there is no day to draw."
      >
        <div
          role="img"
          aria-label="No sales to draw in this range."
          className={`flex ${PLOT_HEIGHT} items-center justify-center rounded-lg bg-surface-subtle`}
        >
          <p className="text-dense text-text-muted">No days to draw in this range.</p>
        </div>
      </ChartFrame>
    )
  }

  const total = points.reduce((sum, point) => sum + point.grossKobo, 0)
  const busiest = points.reduce(
    (best, point) => (point.grossKobo > best.grossKobo ? point : best),
    points[0],
  )

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      textAlternative={`${formatNaira(total)} of gross sales over ${points.length} ${
        points.length === 1 ? "day" : "days"
      }. The busiest day was ${day(busiest.day)} at ${formatNaira(busiest.grossKobo)}.`}
      table={<DailyTable points={points} />}
      actions={
        <span className="rounded-full bg-tint-green-bg px-2.5 py-1 text-caption font-medium text-tint-green-fg">
          {`Peak ${formatNaira(busiest.grossKobo)} on ${day(busiest.day)}`}
        </span>
      }
    >
      <InteractiveChart
        days={points.map((point) => point.day)}
        series={[
          { name: "Gross sales", kind: "money", values: points.map((point) => point.grossKobo) },
        ]}
        detail={[
          { name: "Your earnings", kind: "money", values: points.map((point) => point.vendorNetKobo) },
          { name: "Orders", kind: "count", values: points.map((point) => point.orders) },
        ]}
        variant="area"
        heightClass={PLOT_HEIGHT}
        label={`${title}: ${formatNaira(total)} over ${points.length} ${
          points.length === 1 ? "day" : "days"
        }. The busiest day was ${day(busiest.day)} at ${formatNaira(busiest.grossKobo)}.`}
      />
    </ChartFrame>
  )
}
