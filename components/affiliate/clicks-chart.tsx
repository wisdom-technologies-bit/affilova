import { ChartFrame } from "@/components/ds/chart-frame"
import { InteractiveChart } from "@/components/charts/interactive-chart"
import { formatCount } from "@/lib/affiliate/definitions"
import type { DailyPoint } from "@/lib/affiliate/read-types"
import { formatLagosDate } from "@/lib/catalog/format"

// Clicks per day, as two smooth lines: every click, and the unique ones.
//
// The shape is plain SVG, drawn on the server. There is no chart library and no
// third-party runtime, which matters twice: the review screenshots are static
// HTML and a client-only chart would be an empty box in them, and the first-load
// weight rule in docs/icons.md has no room for one.
//
// The plot itself comes from components/charts/interactive-chart.tsx, which the
// merchant charts use too: the axis, the crosshair, the tooltip, the keyboard
// cursor and the live region are one implementation rather than three copies.
// The fill under the clicks line is the `chartFill` gradient token, built from
// that token rather than written here, so the SVG and the CSS custom property
// cannot drift apart.
//
// What the figure keeps:
//   * an aria-label that states the total, the busiest day and the range, so the
//     shape is never the only place the numbers live;
//   * a real table in the disclosure, so a keyboard and a screen reader reach
//     every day without a hover;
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
  activeIndex = null,
}: {
  points: readonly DailyPoint[]
  /** The days the line covers, already formatted. */
  rangeLabel: string
  /**
   * The day the reading cursor starts on.
   *
   * Nothing in the product passes this: the cursor follows the pointer and the
   * arrow keys. It exists because the review pages are static HTML with no
   * script, so the hover state has to be rendered rather than performed, and a
   * screenshot of it is how the tooltip is checked at four widths.
   */
  activeIndex?: number | null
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
      <InteractiveChart
        days={points.map((point) => point.day)}
        series={[
          { name: "Clicks", kind: "count", values: points.map((point) => point.clicks) },
          { name: "Unique clicks", kind: "count", values: points.map((point) => point.uniqueClicks) },
        ]}
        detail={[
          { name: "Orders", kind: "count", values: points.map((point) => point.orders) },
          { name: "Commission", kind: "money", values: points.map((point) => point.commissionKobo) },
        ]}
        variant="area"
        heightClass={PLOT_HEIGHT}
        initialIndex={activeIndex}
        label={`${title}: ${formatCount(total)} clicks over ${points.length} ${
          points.length === 1 ? "day" : "days"
        }, ${rangeLabel}. The busiest day was ${day(busiest.day)} with ${formatCount(
          busiest.clicks,
        )} clicks.`}
      />
    </ChartFrame>
  )
}
