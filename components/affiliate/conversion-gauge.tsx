import { ChartFrame } from "@/components/ds/chart-frame"
import { formatBpsPercent, formatCount } from "@/lib/affiliate/definitions"
import type { Overview } from "@/lib/affiliate/read-types"

// Conversion, as a radial gauge.
//
// It shows one number: the conversion rate the read action already returned,
// which is orders divided by unique clicks. There is no goal, no target and no
// "on track": the product does not know what a good rate is for this account, so
// it does not pretend to. The ring is filled to the value and no further.
//
// The number is in the middle in text, the sentence under it says what it means,
// and the disclosure carries the same figure in a table, so nothing depends on
// the arc.

const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export function ConversionGauge({
  overview,
  rangeLabel,
}: {
  overview: Overview
  /** The days the number covers, already formatted. */
  rangeLabel: string
}) {
  const title = "Conversion"
  const subtitle = "Unique clicks that turned into a paid order."
  const percent = formatBpsPercent(overview.conversionBps)
  const filled = Math.min(1, Math.max(0, overview.conversionBps / 10_000))
  const dash = `${(filled * CIRCUMFERENCE).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      textAlternative={`${percent}: ${formatCount(overview.orders)} orders from ${formatCount(
        overview.uniqueClicks,
      )} unique clicks, ${rangeLabel}.`}
      table={
        <table className="w-full border-collapse text-dense">
          <caption className="sr-only">Conversion rate for the range.</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
                Measure
              </th>
              <th scope="col" className="py-1.5 text-right font-medium text-text-muted">
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
                Conversion rate
              </th>
              <td className="tabular py-1.5 text-right text-foreground">{percent}</td>
            </tr>
          </tbody>
        </table>
      }
    >
      <div className="flex items-center gap-4">
        <div className="relative h-24 w-24 shrink-0">
          <svg
            viewBox="0 0 100 100"
            role="img"
            aria-label={`Conversion rate: ${percent}.`}
            className="h-full w-full -rotate-90"
          >
            <circle
              cx={50}
              cy={50}
              r={RADIUS}
              fill="none"
              strokeWidth={10}
              className="stroke-surface-muted"
            />
            <circle
              cx={50}
              cy={50}
              r={RADIUS}
              fill="none"
              strokeWidth={10}
              strokeLinecap="round"
              strokeDasharray={dash}
              className="stroke-brand-600"
            />
          </svg>

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="tabular text-h3 text-foreground">{percent}</span>
          </div>
        </div>

        <p className="min-w-0 text-dense text-text-muted">
          {formatCount(overview.orders)} orders from {formatCount(overview.uniqueClicks)} unique
          clicks.
        </p>
      </div>
    </ChartFrame>
  )
}
