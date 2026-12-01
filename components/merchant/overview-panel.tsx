import Link from "next/link"

import { Button } from "@/components/ui/button"
import { ChartFrame } from "@/components/ds/chart-frame"
import { StackedShareBar } from "@/components/charts/stacked-share-bar"
import { DayOfWeekStrip } from "@/components/charts/day-of-week-strip"
import { dayOfWeekTotals, peakIndex, SPARKLINE_MIN_POINTS } from "@/components/charts/derive"
import { KpiCard, FeatureKpi, type KpiSparkline } from "@/components/affiliate/kpi-card"
import { KPI_COLUMNS_XL, spanClassXl, spansFor } from "@/components/affiliate/kpi-grid"
import { EmptyPanel } from "@/components/ds/empty-panel"
import { ErrorNotice } from "@/components/affiliate/status-pill"
import { ArrowCounterClockwise, Coins, Package, Percent, Receipt, Users } from "@/components/ds/icons"
import { VendorBalanceCard } from "@/components/merchant/balance-card"
import { VendorOrdersChart } from "@/components/merchant/orders-chart"
import { VendorSalesChart } from "@/components/merchant/sales-chart"
import { SkeletonVendorOverview } from "@/components/merchant/skeletons"
import { formatLagosDate } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"
import { daysInclusive, type LagosRange } from "@/lib/dates/lagos"
import { VENDOR_METRICS, VENDOR_METRIC_LIST, WITHDRAWALS_NOTE } from "@/lib/merchant/definitions"
import {
  formatBpsPercent,
  type VendorDailyPoint,
  type VendorOverview,
  type VendorTopProduct,
} from "@/lib/merchant/types"
import { cn } from "@/lib/utils"

// The merchant overview: what the range earned, what happened inside it, and what
// sold, in the order a vendor asks the question.
//
//   the numbers   one feature card ("Your earnings", which is what the data calls
//                 the vendor's own share) and six small ones: gross sales,
//                 orders, refunds, the affiliate share, the platform fee and the
//                 balance ring. Two columns on a phone, four from 1280 up, and the
//                 span of the last card is computed by kpi-grid.ts so the grid
//                 cannot develop a hole.
//   the shape     gross sales per day across two thirds, and where the money went
//                 across the last third.
//   the week      orders per day in bars, and the weekday strip: the same series
//                 cut by weekday in Lagos time.
//   the products  what sold most, with each product's share of the range.
//
// Nothing here invents a comparison. The read returns totals for one range and
// nothing to compare them with, so no card shows a change chip and no chart draws
// a previous period.
//
// A sparkline is drawn only where the daily series holds the metric: gross sales
// and orders arrive per day, and refunds, the affiliate share and the platform fee
// arrive as one figure for the range, so those three cards have no sparkline
// rather than a shape made of something else.

/** The photograph in the empty state: a seller at a laptop, which is the work the steps describe. */
const EMPTY_PHOTO = { src: "/images/photography/auth-main.jpg", width: 800, height: 1200 }

/** The fewest days a weekday strip needs before it can say anything. */
const WEEKDAY_MIN_DAYS = 7

/** The share of orders that came through an affiliate link, in basis points. */
function affiliateShareBps(overview: VendorOverview): number {
  return overview.orders === 0
    ? 0
    : Math.round((overview.affiliateOrders * 10000) / overview.orders)
}

/** A card's sparkline, from the daily series the card's total is summed from. */
function sparklineFor(values: readonly number[], days: readonly string[]): KpiSparkline | undefined {
  if (values.length < SPARKLINE_MIN_POINTS || days.length !== values.length) {
    return undefined
  }

  const highest = days[peakIndex(values)]

  return highest === undefined
    ? undefined
    : { values, highest: formatLagosDate(`${highest}T12:00:00Z`) }
}

/**
 * What a vendor with nothing to show should do next.
 *
 * The three steps are the ones the product actually has today: a draft with a
 * price, a cover and a file, and then publishing it. There is no fourth step
 * about promoting it, because a vendor cannot do that from this page yet.
 */
function EmptyVendorOverview() {
  return (
    <EmptyPanel
      headingId="vendor-overview-empty-heading"
      photo={EMPTY_PHOTO}
      heading="Add your first product"
      body="No sales in this range yet. Sales appear here as soon as someone buys one of your products."
      steps={[
        { text: "Create a product and set its price." },
        { text: "Add a cover image and the file buyers receive." },
        { text: "Publish it, then share the link." },
      ]}
      action={
        <Button asChild>
          <Link href="/products/new">Create a product</Link>
        </Button>
      }
    />
  )
}

export function MerchantOverviewPanel({
  range,
  overview,
  series,
  topProducts,
  error = null,
  loading = false,
  covers = {},
}: {
  range: LagosRange
  /** The Lagos day the page was rendered. Kept for callers that still pass it. */
  today: string
  overview: VendorOverview | null
  series: readonly VendorDailyPoint[]
  topProducts: readonly VendorTopProduct[]
  error?: string | null
  loading?: boolean
  /**
   * Cover images by product id, for the review pages only.
   *
   * The top-products read returns no cover, so the real page always draws the
   * designed placeholder. The review fixtures hand a few products one of the
   * repository's own photographs so both states are visible in a screenshot; no
   * query and no field was added for it.
   */
  covers?: Readonly<Record<string, string>>
}) {
  const fromLabel = formatLagosDate(`${range.from}T12:00:00Z`)
  const toLabel = formatLagosDate(`${range.to}T12:00:00Z`)
  const rangeLabel = `${fromLabel} to ${toLabel}`

  // Six small cards after the feature card. The span of the last one is
  // computed, so a different count cannot leave a hole in the grid.
  const spans = spansFor(6, KPI_COLUMNS_XL.xl)
  const lastSpan = spanClassXl(spans[spans.length - 1])

  const topRevenue = topProducts.reduce((sum, product) => sum + product.grossKobo, 0)

  const days = series.map((point) => point.day)
  const weekdayTotals = dayOfWeekTotals(series, (point) => point.orders)
  const showWeekday = daysInclusive(range.from, range.to) >= WEEKDAY_MIN_DAYS

  // Where the money went. The three parts are the split the database guarantees
  // for every order line: the platform fee, the affiliate's share and the
  // vendor's own net. Refunds are not a fourth slice: a refund is a portion of
  // the gross that came back, and it is already inside the gross this bar
  // divides, so drawing it as a segment would make the bar add to more than the
  // gross it claims to split. It is stated in words beside the bar instead.
  const split = overview
    ? [
        { label: "Platform fee", amountKobo: overview.platformFeeKobo },
        { label: "Affiliate share", amountKobo: overview.affiliateCommissionKobo },
        { label: "Your earnings", amountKobo: overview.vendorNetKobo },
      ].filter((part) => part.amountKobo > 0)
    : []
  const splitTotal = split.reduce((sum, part) => sum + part.amountKobo, 0)
  const splitGap = overview === null ? 0 : Math.max(0, overview.grossKobo - splitTotal)

  return (
    <div className="space-y-6">
      {error === null ? null : <ErrorNotice message={error} />}

      {loading || overview === null ? (
        <SkeletonVendorOverview />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <FeatureKpi
              metric={VENDOR_METRICS.net}
              kobo={overview.vendorNetKobo}
              rangeLabel={rangeLabel}
            />
            <KpiCard
              metric={VENDOR_METRICS.gross}
              value={formatNaira(overview.grossKobo)}
              icon={Coins}
              tint="blue"
              sparkline={sparklineFor(
                series.map((point) => point.grossKobo),
                days,
              )}
            />
            <KpiCard
              metric={VENDOR_METRICS.orders}
              value={String(overview.orders)}
              icon={Receipt}
              tint="violet"
              sparkline={sparklineFor(
                series.map((point) => point.orders),
                days,
              )}
            />
            <KpiCard
              metric={VENDOR_METRICS.refunds}
              value={`${overview.refundsCount} · ${formatBpsPercent(overview.refundRateBps)}`}
              hint={`${formatNaira(overview.refundsKobo)} refunded`}
              icon={ArrowCounterClockwise}
              tint="amber"
            />
            <KpiCard
              metric={VENDOR_METRICS.affiliateShare}
              value={formatBpsPercent(affiliateShareBps(overview))}
              hint={`${overview.affiliateOrders} of ${overview.orders} orders`}
              icon={Users}
              tint="rose"
            />
            <KpiCard
              metric={VENDOR_METRICS.platformFee}
              value={formatNaira(overview.platformFeeKobo)}
              icon={Percent}
              tint="green"
            />
            <VendorBalanceCard
              availableKobo={overview.availableKobo}
              pendingKobo={overview.pendingKobo}
              className={lastSpan}
            />
          </dl>

          <p className="rounded-2xl border border-border bg-surface-subtle px-4 py-3 text-dense text-text-muted">
            {WITHDRAWALS_NOTE} Your available balance is what you can withdraw.{" "}
            <Link
              href="/payout-details"
              className="focus-ring rounded-sm font-medium text-brand-700 underline-offset-4 hover:underline"
            >
              Open payout details
            </Link>
            .
          </p>

          {overview.orders === 0 ? (
            <EmptyVendorOverview />
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-3">
                <div className="min-w-0 lg:col-span-2">
                  <VendorSalesChart points={series} title="Gross sales per day" />
                </div>

                <div className="min-w-0">
                  <ChartFrame
                    title="Where the money went"
                    subtitle="Each order line splits into these parts."
                    textAlternative={`Of ${formatNaira(
                      splitTotal,
                    )} in gross sales, ${split
                      .map((part) => `${part.label.toLowerCase()} took ${formatNaira(part.amountKobo)}`)
                      .join(", ")}.${
                      overview.refundsKobo === 0
                        ? ""
                        : ` ${formatNaira(overview.refundsKobo)} came back in refunds, which is a part of the gross and not a fourth slice.`
                    }`}
                    table={
                      <table className="w-full border-collapse text-dense">
                        <caption className="sr-only">
                          The parts of gross sales in this range, with their amounts.
                        </caption>
                        <thead>
                          <tr className="border-b border-border">
                            <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
                              Part
                            </th>
                            <th scope="col" className="py-1.5 text-right font-medium text-text-muted">
                              Amount
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {split.map((part) => (
                            <tr key={part.label} className="border-b border-border">
                              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
                                {part.label}
                              </th>
                              <td className="tabular py-1.5 text-right text-foreground">
                                {formatNaira(part.amountKobo)}
                              </td>
                            </tr>
                          ))}
                          <tr className="border-b border-border">
                            <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
                              Refunds
                            </th>
                            <td className="tabular py-1.5 text-right text-foreground">
                              {formatNaira(overview.refundsKobo)}
                            </td>
                          </tr>
                          <tr>
                            <th scope="row" className="py-1.5 pr-3 text-left font-normal text-foreground">
                              Gross sales
                            </th>
                            <td className="tabular py-1.5 text-right font-medium text-foreground">
                              {formatNaira(overview.grossKobo)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    }
                  >
                    <StackedShareBar
                      parts={split}
                      ariaLabel={`Gross sales of ${formatNaira(
                        splitTotal,
                      )} split into ${split
                        .map((part) => `${part.label} ${formatNaira(part.amountKobo)}`)
                        .join(", ")}.`}
                    />

                    {overview.refundsKobo === 0 ? null : (
                      <p className="mt-3 text-caption text-text-subtle">
                        {`${formatNaira(overview.refundsKobo)} came back in refunds. That money is already inside the gross above, so it is not a fourth slice.`}
                      </p>
                    )}

                    {splitGap === 0 ? null : (
                      <p className="mt-1 text-caption text-text-subtle">
                        {`The other ${formatNaira(splitGap)} of the gross is tax on the sale, which is not one of these parts.`}
                      </p>
                    )}
                  </ChartFrame>
                </div>
              </div>

              <div className={showWeekday ? "grid gap-4 lg:grid-cols-2" : "grid gap-4"}>
                <div className="min-w-0">
                  <VendorOrdersChart points={series} />
                </div>

                {showWeekday ? (
                  <div className="min-w-0">
                    <ChartFrame
                      title="Which days brought orders"
                      subtitle="The same orders, added up by weekday in Lagos time."
                      textAlternative={`Your orders by weekday over ${rangeLabel}: ${weekdayTotals
                        .map((entry) => `${entry.label} ${entry.total}`)
                        .join(", ")}.`}
                      table={
                        <table className="w-full border-collapse text-dense">
                          <caption className="sr-only">
                            Orders by weekday, with the days each total covers.
                          </caption>
                          <thead>
                            <tr className="border-b border-border">
                              <th scope="col" className="py-1.5 pr-3 text-left font-medium text-text-muted">
                                Weekday
                              </th>
                              <th scope="col" className="py-1.5 pr-3 text-right font-medium text-text-muted">
                                Orders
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
                                  {entry.total}
                                </td>
                                <td className="tabular py-1.5 text-right text-foreground">
                                  {entry.days}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      }
                    >
                      <DayOfWeekStrip totals={weekdayTotals} valueLabel="orders" />
                    </ChartFrame>
                  </div>
                ) : null}
              </div>

              <section
                aria-labelledby="vendor-top-products-heading"
                className="rounded-2xl border border-border bg-background p-4 shadow-card sm:p-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <h2 id="vendor-top-products-heading" className="text-h3 text-foreground">
                      Top products
                    </h2>
                    <p className="mt-1 text-small text-text-muted">
                      Ranked by what each product sold in this range.
                    </p>
                  </div>
                  <p className="tabular text-small text-text-subtle">{formatNaira(topRevenue)} in total</p>
                </div>

                {topProducts.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-border bg-surface-subtle px-4 py-6 text-center text-dense text-text-muted">
                    No product sold in this range yet.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-4">
                    {topProducts.map((product) => {
                      const cover = covers[product.productId]
                      const share =
                        topRevenue <= 0 ? 0 : Math.round((product.grossKobo / topRevenue) * 100)

                      return (
                        <li key={product.productId} className="flex items-start gap-3">
                          {cover === undefined ? (
                            // The read returns no cover for a top product, so the row
                            // wears the designed placeholder rather than a broken image.
                            <span
                              aria-hidden="true"
                              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-tint-neutral-bg text-tint-neutral-fg"
                            >
                              <Package size="md" />
                            </span>
                          ) : (
                            <img
                              src={cover}
                              alt=""
                              width={56}
                              height={56}
                              loading="lazy"
                              decoding="async"
                              className="h-14 w-14 shrink-0 rounded-xl object-cover"
                            />
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <p
                                className="truncate text-dense font-medium text-foreground"
                                title={product.title}
                              >
                                {product.title}
                              </p>
                              <p className="tabular shrink-0 text-dense font-medium text-foreground">
                                {formatNaira(product.grossKobo)}
                              </p>
                            </div>

                            <p className="tabular mt-0.5 text-caption text-text-subtle">
                              {product.orders === 1 ? "1 order" : `${product.orders} orders`}
                              {product.refunds === 0
                                ? ""
                                : product.refunds === 1
                                  ? " · 1 refund"
                                  : ` · ${product.refunds} refunds`}
                            </p>

                            <div className="mt-2 flex items-center gap-2">
                              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-muted">
                                <span
                                  className={cn("block h-full rounded-full bg-brand-500")}
                                  style={{ width: `${share}%` }}
                                />
                              </span>
                              <span className="tabular w-9 shrink-0 text-right text-caption text-text-subtle">
                                {`${share}%`}
                              </span>
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            </>
          )}

          <details className="rounded-2xl border border-border bg-background px-4 py-3 shadow-card sm:px-5">
            <summary className="focus-ring inline-flex min-h-control-sm cursor-pointer items-center rounded-sm text-small font-medium text-foreground">
              How these are calculated
            </summary>
            <dl className="mt-3 space-y-3">
              {VENDOR_METRIC_LIST.map((metric) => (
                <div key={metric.label}>
                  <dt className="text-dense font-medium text-foreground">{metric.label}</dt>
                  <dd className="text-dense text-text-muted">{metric.definition}</dd>
                  <dd className="text-caption text-text-subtle">{metric.how}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </div>
  )
}
