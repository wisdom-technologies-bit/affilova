import Link from "next/link"

import {
  Bank,
  Clock,
  Coins,
  CursorClick,
  Percent,
  Receipt,
  Target,
  Users,
} from "@/components/ds/icons"
import { ClicksChart } from "@/components/affiliate/clicks-chart"
import { Button } from "@/components/ui/button"
import { InlineAlert } from "@/components/ds/inline-alert"
import { DataTable, type Column } from "@/components/affiliate/data-table"
import { FeatureKpi, KpiCard } from "@/components/affiliate/kpi-card"
import { SkeletonChart, SkeletonKpis, SkeletonRows } from "@/components/affiliate/skeletons"
import { ErrorNotice } from "@/components/affiliate/status-pill"
import { formatBpsPercent, formatCount, HOW_CALCULATED, METRICS } from "@/lib/affiliate/definitions"
import type { DailyPoint, Overview } from "@/lib/affiliate/read-types"
import { formatNaira } from "@/lib/catalog/money"
import { formatLagosDate } from "@/lib/catalog/format"
import type { LagosRange } from "@/lib/dates/lagos"

// The affiliate overview: eight numbers, a chart and the daily table, all for one
// range of Lagos days.
//
// The order is the order a person asks the question in: what did I earn, what
// happened, and what is every day's share of it. One card carries the money the
// page is about, on the dark feature surface, and the other seven stay quiet
// white cards with a mark in the corner.
//
// The definitions are not decoration. Each card carries its sentence on hover,
// and the same sentences sit in the "How these are calculated" disclosure, so
// nobody has to guess what "Earnings per 100 clicks" means.
//
// Nothing here invents a comparison. The read actions return totals for one
// range and nothing to compare them with, so no card shows a change chip and no
// chart draws a previous period. An empty range is a designed panel, not an
// apology: it says what is missing and offers the one thing to do next.

/** The mark in each card's disc. Decorative: the label carries the meaning. */
const KPI_ICONS = {
  clicks: CursorClick,
  uniqueClicks: Users,
  orders: Receipt,
  conversion: Percent,
  epc: Target,
  pending: Clock,
  available: Bank,
} as const

/**
 * The one photograph inside the app: a creator's desk, in the empty state, where
 * it is doing real work (it is the thing the steps below it talk about). It is
 * decorative, so it carries alt="", and it is lazy: it is the first thing not to
 * load on a slow connection.
 *
 * A plain <img> rather than next/image, because next.config.mjs turns the image
 * optimiser off: the component would render the same element and add its client
 * runtime to the page for nothing. The width and the height are still stated, so
 * the 16:9 box is reserved before the file arrives.
 */
function EmptyOverview() {
  const steps = ["Browse the marketplace", "Choose a product", "Copy your link"]

  return (
    <section
      aria-labelledby="overview-empty-heading"
      className="grid overflow-hidden rounded-xl border border-border bg-background md:grid-cols-2"
    >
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

export function OverviewPanel({
  range,
  overview,
  series,
  error = null,
  loading = false,
}: {
  range: LagosRange
  /** The Lagos day the page was rendered, kept for callers that still pass it. */
  today: string
  overview: Overview | null
  series: readonly DailyPoint[]
  error?: string | null
  loading?: boolean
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

  return (
    <div className="space-y-6">
      {error === null ? null : <ErrorNotice message={error} />}

      {loading || overview === null ? (
        <>
          <SkeletonKpis cards={8} feature />
          <SkeletonChart />
          <SkeletonRows rows={4} label="Loading the daily numbers" />
        </>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <FeatureKpi metric={METRICS.commission} value={formatNaira(overview.commissionKobo)} />
            <KpiCard metric={METRICS.clicks} value={formatCount(overview.clicks)} icon={KPI_ICONS.clicks} />
            <KpiCard
              metric={METRICS.uniqueClicks}
              value={formatCount(overview.uniqueClicks)}
              icon={KPI_ICONS.uniqueClicks}
            />
            <KpiCard metric={METRICS.orders} value={formatCount(overview.orders)} icon={KPI_ICONS.orders} />
            <KpiCard
              metric={METRICS.conversion}
              value={formatBpsPercent(overview.conversionBps)}
              icon={KPI_ICONS.conversion}
            />
            <KpiCard
              metric={METRICS.epc}
              value={formatNaira(overview.epcKoboPer100Clicks)}
              icon={KPI_ICONS.epc}
            />
            <KpiCard
              metric={METRICS.pending}
              value={formatNaira(overview.balance.pendingKobo)}
              icon={KPI_ICONS.pending}
            />
            <KpiCard
              metric={METRICS.available}
              value={formatNaira(overview.balance.availableKobo)}
              icon={KPI_ICONS.available}
              className="lg:col-span-2"
            />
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
              <ClicksChart
                points={series}
                title="Clicks per day"
                subtitle={METRICS.clicks.definition}
                rangeLabel={`${fromLabel} to ${toLabel}`}
              />

              <section aria-labelledby="overview-daily-heading" className="space-y-2">
                <h2 id="overview-daily-heading" className="text-h3 text-foreground">
                  Every day in the range
                </h2>
                <DataTable
                  caption={`Daily clicks, orders and commission from ${range.from} to ${range.to}`}
                  columns={columns}
                  rows={series}
                  rowKey={(point) => point.day}
                  emptyMessage="No days in this range."
                />
              </section>
            </>
          )}

          <details className="rounded-lg border border-border bg-background px-4 py-3">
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
