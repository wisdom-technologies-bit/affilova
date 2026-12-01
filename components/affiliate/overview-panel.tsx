import Link from "next/link"

import { ChartFrame } from "@/components/ds/chart-frame"
import { Funnel } from "@/components/charts/funnel"
import { DayOfWeekStrip } from "@/components/charts/day-of-week-strip"
import { dayOfWeekTotals, peakIndex, SPARKLINE_MIN_POINTS } from "@/components/charts/derive"
import { CursorClick, Percent, Receipt, Target, Users } from "@/components/ds/icons"
import { BalanceCard } from "@/components/affiliate/balance-card"
import { ClicksChart } from "@/components/affiliate/clicks-chart"
import { Button } from "@/components/ui/button"
import { InlineAlert } from "@/components/ds/inline-alert"
import { DataTable, type Column } from "@/components/affiliate/data-table"
import { FeatureKpi, KpiCard, type KpiSparkline, type KpiTint } from "@/components/affiliate/kpi-card"
import { spanClass, spansFor } from "@/components/affiliate/kpi-grid"
import { OrdersChart } from "@/components/affiliate/orders-chart"
import { SkeletonChart, SkeletonKpis, SkeletonRows } from "@/components/affiliate/skeletons"
import { ErrorNotice } from "@/components/affiliate/status-pill"
import { formatBpsPercent, formatCount, HOW_CALCULATED, METRICS } from "@/lib/affiliate/definitions"
import type { DailyPoint, Overview } from "@/lib/affiliate/read-types"
import { formatNaira } from "@/lib/catalog/money"
import { formatLagosDate } from "@/lib/catalog/format"
import { daysInclusive, type LagosRange } from "@/lib/dates/lagos"

// The affiliate overview: the money, the numbers behind it, four charts and the
// daily table, all for one range of Lagos days.
//
// The order is the order a person asks the question in: what did I earn, what
// happened, and which days it happened on.
//
//   the numbers   the dark feature card (commission, two columns), clicks, unique
//                 clicks, orders, conversion, earnings per 100 clicks, and the
//                 balance ring. Seven cards, eight cells, no hole at any width:
//                 the span of the last card is computed by kpi-grid.ts.
//   the shape     clicks per day across two thirds, and the funnel from clicks to
//                 orders across the last third.
//   the week      orders per day in bars, and the weekday strip: the same series
//                 cut by weekday, in Lagos time.
//   the way in    one editorial band: a photograph and the one thing to do next.
//   the detail    every day in a real table, below everything.
//
// Nothing here invents a comparison. The read actions return totals for one range
// and nothing to compare them with, so no card shows a change chip and no chart
// draws a previous period. Every derived figure (a per-day conversion, a weekday
// total, a funnel rate) is a division or a sum of values the read already
// returned, and each one lives in components/charts/derive.ts where it is tested.
//
// An empty range is a designed panel, not an apology: it says what is missing and
// offers the one thing to do next.

/** The mark in each card's disc. Decorative: the label carries the meaning. */
const KPI_ICONS = {
  clicks: CursorClick,
  uniqueClicks: Users,
  orders: Receipt,
  conversion: Percent,
  epc: Target,
} as const

/**
 * The tint of each disc. Five tints across the row, each a measured pair, each a
 * second signal after the label.
 */
const KPI_TINT: Record<keyof typeof KPI_ICONS, KpiTint> = {
  clicks: "green",
  uniqueClicks: "blue",
  orders: "violet",
  conversion: "amber",
  epc: "rose",
}

/** The fewest days a weekday strip needs before it can say anything. */
const WEEKDAY_MIN_DAYS = 7

/**
 * A card's sparkline, from the same daily series the card's total is summed from.
 *
 * It carries the one fact the shape holds, in words, for a screen reader: the
 * highest day. Below three points there is no shape to draw, so there is no
 * sparkline and no sentence either.
 */
function sparklineFor(values: readonly number[], days: readonly string[]): KpiSparkline | undefined {
  if (values.length < SPARKLINE_MIN_POINTS || days.length !== values.length) {
    return undefined
  }

  const highest = days[peakIndex(values)]

  return highest === undefined
    ? undefined
    : { values, highest: formatLagosDate(`${highest}T12:00:00Z`) }
}

/** One step of the funnel: its name, its count and the noun the sentence uses. */
function funnelInput(overview: Overview): { label: string; value: number; noun?: string }[] {
  return [
    { label: "Clicks", value: overview.clicks, noun: "clicks" },
    { label: "Unique clicks", value: overview.uniqueClicks, noun: "unique visitors" },
    { label: "Orders", value: overview.orders, noun: "paid orders" },
  ]
}

/**
 * The one photograph inside the app: a creator's desk, where it is doing real
 * work (it is the thing the words beside it talk about). It is decorative, so it
 * carries alt="", and it is lazy: it is the first thing not to load on a slow
 * connection.
 *
 * A plain <img> rather than next/image, because next.config.mjs turns the image
 * optimiser off: the component would render the same element and add its client
 * runtime to the page for nothing. The width and the height are still stated, so
 * the 16:9 box is reserved before the file arrives.
 */
function OverviewPhoto() {
  return (
    <div className="relative aspect-video md:aspect-auto md:h-full">
      <img
        src="/images/photography/dashboard-promo.jpg"
        alt=""
        width={1280}
        height={720}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover"
      />
    </div>
  )
}

function EmptyOverview() {
  const steps = ["Browse the marketplace", "Choose a product", "Copy your link"]

  return (
    <section
      aria-labelledby="overview-empty-heading"
      className="grid overflow-hidden rounded-2xl border border-border bg-wash-gradient shadow-card md:grid-cols-2"
    >
      <OverviewPhoto />

      <div className="p-6 sm:p-8">
        <h2 id="overview-empty-heading" className="text-h2 text-foreground">
          Create your first tracked link
        </h2>

        <ol className="mt-4 space-y-3">
          {steps.map((step, index) => (
            <li key={step} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="tabular mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-caption font-medium text-brand-700"
              >
                {index + 1}
              </span>
              <span className="text-dense text-text-muted">{step}</span>
            </li>
          ))}
        </ol>

        <Button asChild className="mt-6">
          <Link href="/marketplace">Find a product to promote</Link>
        </Button>
      </div>
    </section>
  )
}

/**
 * The band at the foot of a working overview: the same photograph and the one
 * action it describes, for an account that already has clicks.
 *
 * It is not shown when the account has no clicks at all, because the empty state
 * above already uses that photograph and the same button, and two of them on one
 * page is a page repeating itself.
 */
function PromoteBand() {
  return (
    <section
      aria-labelledby="overview-promote-heading"
      className="grid overflow-hidden rounded-2xl border border-border bg-wash-gradient shadow-card md:grid-cols-2"
    >
      <OverviewPhoto />

      <div className="p-6 sm:p-8">
        <h2 id="overview-promote-heading" className="text-h2 text-foreground">
          Find a product to promote
        </h2>
        <p className="mt-2 max-w-[46ch] text-dense text-text-muted">
          Pick a product from the marketplace and copy your link. Every click it brings is counted
          here.
        </p>
        <Button asChild className="mt-5">
          <Link href="/marketplace">Browse the marketplace</Link>
        </Button>
      </div>
    </section>
  )
}

export function OverviewPanel({
  range,
  overview,
  series,
  error = null,
  loading = false,
  chartCursor = null,
}: {
  range: LagosRange
  /** The Lagos day the page was rendered, kept for callers that still pass it. */
  today: string
  overview: Overview | null
  series: readonly DailyPoint[]
  error?: string | null
  loading?: boolean
  /** The day the clicks chart opens on. Only the review pages pass this. */
  chartCursor?: number | null
}) {
  const columns: readonly Column<DailyPoint>[] = [
    { key: "day", header: "Day", render: (point) => formatLagosDate(`${point.day}T12:00:00Z`) },
    { key: "clicks", header: "Clicks", align: "end", render: (point) => formatCount(point.clicks) },
    {
      key: "unique",
      header: "Unique clicks",
      align: "end",
      render: (point) => formatCount(point.uniqueClicks),
    },
    { key: "orders", header: "Orders", align: "end", render: (point) => formatCount(point.orders) },
    {
      key: "commission",
      header: "Commission",
      align: "end",
      render: (point) => formatNaira(point.commissionKobo),
    },
  ]

  const isEmpty =
    overview !== null &&
    overview.clicks === 0 &&
    overview.orders === 0 &&
    overview.commissionKobo === 0

  const fromLabel = formatLagosDate(`${range.from}T12:00:00Z`)
  const toLabel = formatLagosDate(`${range.to}T12:00:00Z`)
  const rangeLabel = `${fromLabel} to ${toLabel}`

  // Six small cards after the feature card. The span of the last one is
  // computed, so a different count cannot leave a hole in the grid.
  const spans = spansFor(6, 4)

  const days = series.map((point) => point.day)
  const weekdayTotals = dayOfWeekTotals(series, (point) => point.clicks)
  const showWeekday = daysInclusive(range.from, range.to) >= WEEKDAY_MIN_DAYS
  const dailyCaption = `Daily clicks, orders and commission from ${range.from} to ${range.to}`

  return (
    <div className="space-y-6">
      {error === null ? null : <ErrorNotice message={error} />}

      {loading || overview === null ? (
        <>
          <SkeletonKpis cards={7} feature />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2">
              <SkeletonChart />
            </div>
            <SkeletonChart />
          </div>
          <SkeletonRows rows={4} label="Loading the daily numbers" />
        </>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <FeatureKpi
              metric={METRICS.commission}
              kobo={overview.commissionKobo}
              rangeLabel={rangeLabel}
            />
            <KpiCard
              metric={METRICS.clicks}
              value={formatCount(overview.clicks)}
              icon={KPI_ICONS.clicks}
              tint={KPI_TINT.clicks}
              sparkline={sparklineFor(
                series.map((point) => point.clicks),
                days,
              )}
            />
            <KpiCard
              metric={METRICS.uniqueClicks}
              value={formatCount(overview.uniqueClicks)}
              icon={KPI_ICONS.uniqueClicks}
              tint={KPI_TINT.uniqueClicks}
              sparkline={sparklineFor(
                series.map((point) => point.uniqueClicks),
                days,
              )}
            />
            <KpiCard
              metric={METRICS.orders}
              value={formatCount(overview.orders)}
              icon={KPI_ICONS.orders}
              tint={KPI_TINT.orders}
              sparkline={sparklineFor(
                series.map((point) => point.orders),
                days,
              )}
            />
            <KpiCard
              metric={METRICS.conversion}
              value={formatBpsPercent(overview.conversionBps)}
              icon={KPI_ICONS.conversion}
              tint={KPI_TINT.conversion}
              sparkline={sparklineFor(
                // The same division the total is: orders over unique clicks,
                // per day. It is a shape, not a claim about any single day.
                series.map((point) =>
                  point.uniqueClicks === 0 ? 0 : (point.orders / point.uniqueClicks) * 100,
                ),
                days,
              )}
            />
            <KpiCard
              metric={METRICS.epc}
              value={formatNaira(overview.epcKoboPer100Clicks)}
              icon={KPI_ICONS.epc}
              tint={KPI_TINT.epc}
              sparkline={sparklineFor(
                series.map((point) =>
                  point.clicks === 0 ? 0 : (point.commissionKobo / point.clicks) * 100,
                ),
                days,
              )}
            />
            <BalanceCard balance={overview.balance} className={spanClass(spans[spans.length - 1])} />
          </dl>

          {overview.balance.negative ? (
            <InlineAlert tone="warning">
              Your balance is below zero by {formatNaira(Math.abs(overview.balance.totalKobo))}. This
              happens when a sale you had already earned from is refunded. New commission pays it
              back first.
            </InlineAlert>
          ) : null}

          {isEmpty ? (
            <EmptyOverview />
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-3">
                <div className="min-w-0 lg:col-span-2">
                  <ClicksChart points={series} rangeLabel={rangeLabel} activeIndex={chartCursor} />
                </div>

                <div className="min-w-0">
                  <ChartFrame
                    title="From clicks to orders"
                    subtitle="Each step as a share of the one above it."
                    textAlternative={`${formatCount(overview.clicks)} clicks became ${formatCount(
                      overview.uniqueClicks,
                    )} unique visitors, and ${formatCount(overview.orders)} paid ${
                      overview.orders === 1 ? "order" : "orders"
                    }.`}
                    table={
                      <table className="w-full border-collapse text-dense">
                        <caption className="sr-only">
                          Each step of the funnel, its count and its share of the clicks.
                        </caption>
                        <thead>
                          <tr className="border-b border-border">
                            <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
                              Step
                            </th>
                            <th scope="col" className="py-1.5 pr-3 text-right font-medium text-text-muted">
                              Count
                            </th>
                            <th scope="col" className="py-1.5 text-right font-medium text-text-muted">
                              Of clicks
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {funnelInput(overview).map((step, index, all) => (
                            <tr key={step.label} className="border-b border-border last:border-b-0">
                              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
                                {step.label}
                              </th>
                              <td className="tabular py-1.5 pr-3 text-right text-foreground">
                                {formatCount(step.value)}
                              </td>
                              <td className="tabular py-1.5 text-right text-foreground">
                                {all[0].value === 0
                                  ? "0%"
                                  : `${Math.round((step.value / all[0].value) * 100)}%`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    }
                  >
                    <Funnel steps={funnelInput(overview)} />
                  </ChartFrame>
                </div>
              </div>

              <div className={showWeekday ? "grid gap-4 lg:grid-cols-2" : "grid gap-4"}>
                <div className="min-w-0">
                  <OrdersChart points={series} />
                </div>

                {showWeekday ? (
                  <div className="min-w-0">
                    <ChartFrame
                      title="Which days brought clicks"
                      subtitle="The same clicks, added up by weekday in Lagos time."
                      textAlternative={`Your clicks by weekday over ${rangeLabel}: ${weekdayTotals
                        .map((entry) => `${entry.label} ${formatCount(entry.total)}`)
                        .join(", ")}.`}
                      table={
                        <table className="w-full border-collapse text-dense">
                          <caption className="sr-only">
                            Clicks by weekday, with the days each total covers.
                          </caption>
                          <thead>
                            <tr className="border-b border-border">
                              <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
                                Weekday
                              </th>
                              <th scope="col" className="py-1.5 pr-3 text-right font-medium text-text-muted">
                                Clicks
                              </th>
                              <th scope="col" className="py-1.5 text-right font-medium text-text-muted">
                                Days
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {weekdayTotals.map((entry) => (
                              <tr key={entry.weekday} className="border-b border-border last:border-b-0">
                                <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
                                  {entry.label}
                                </th>
                                <td className="tabular py-1.5 pr-3 text-right text-foreground">
                                  {formatCount(entry.total)}
                                </td>
                                <td className="tabular py-1.5 text-right text-foreground">
                                  {formatCount(entry.days)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      }
                    >
                      <DayOfWeekStrip totals={weekdayTotals} valueLabel="clicks" />
                    </ChartFrame>
                  </div>
                ) : null}
              </div>

              <PromoteBand />

              <section
                aria-labelledby="overview-daily-heading"
                className="hidden rounded-2xl border border-border bg-background p-4 shadow-card sm:p-5 lg:block"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="overview-daily-heading" className="text-h3 text-foreground">
                    Every day in the range
                  </h2>
                  <p className="text-caption text-text-subtle">{rangeLabel}</p>
                </div>
                <div className="mt-3">
                  <DataTable
                    caption={dailyCaption}
                    columns={columns}
                    rows={series}
                    rowKey={(point) => point.day}
                    emptyMessage="No days in this range."
                  />
                </div>
              </section>

              {/* On a phone the same table sits behind the disclosure the charts
                  already use, so the page ends where the reading ends. */}
              <details className="rounded-2xl border border-border bg-background px-4 py-3 shadow-card lg:hidden">
                <summary
                  id="overview-daily-phone-heading"
                  className="focus-ring inline-flex min-h-control-md cursor-pointer items-center rounded-sm text-dense font-medium text-foreground"
                >
                  Every day in the range
                </summary>
                <div className="mt-3">
                  <DataTable
                    caption={dailyCaption}
                    columns={columns}
                    rows={series}
                    rowKey={(point) => point.day}
                    emptyMessage="No days in this range."
                  />
                </div>
              </details>
            </>
          )}

          <details className="rounded-2xl border border-border bg-background px-4 py-3 shadow-card">
            <summary className="focus-ring inline-flex min-h-control-md cursor-pointer items-center rounded-sm text-dense font-medium text-foreground">
              How these are calculated
            </summary>
            <dl className="mt-3 space-y-3">
              {HOW_CALCULATED.map((metric) => (
                <div key={metric.label}>
                  <dt className="text-dense font-medium text-foreground">{metric.label}</dt>
                  <dd className="text-dense text-text-muted">
                    {metric.definition} {metric.how}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </div>
  )
}
