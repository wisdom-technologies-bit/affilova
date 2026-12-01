import Link from "next/link"

import { Button } from "@/components/ui/button"
import { KpiCard, FeatureKpi } from "@/components/affiliate/kpi-card"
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
import type { LagosRange } from "@/lib/dates/lagos"
import { VENDOR_METRICS, VENDOR_METRIC_LIST, WITHDRAWALS_NOTE } from "@/lib/merchant/definitions"
import {
  formatBpsPercent,
  type VendorDailyPoint,
  type VendorOverview,
  type VendorTopProduct,
} from "@/lib/merchant/types"

// The merchant overview: what the range earned, what happened inside it, and
// what sold, in the order a vendor asks the question.
//
// The layout is one feature card and six small ones, in a grid that is two
// columns on a phone and four from 1280 up. The feature card is the money the
// page is about — "Your earnings", which is what the data calls the vendor's own
// share — spanning two columns with the range stated in a chip and the definition
// written under it. Beside it: gross sales and orders. Under them: refunds, the
// affiliate share, the platform fee, and the balance as a ring with both amounts
// written beside it.
//
// Nothing here invents a comparison. The read returns totals for one range and
// nothing to compare them with, so no card shows a change chip and no chart draws
// a previous period. The span of the last card is computed by kpi-grid.ts, so a
// card count that leaves a gap fills it rather than leaving a hole that reads as
// a card that failed to load.
//
// Under the numbers: gross sales per day across two thirds of the width and
// orders per day across the last third, then the products that earned the most.
// Every chart is the shared interactive layer, carries a title, one sentence, a
// text alternative and the same numbers in a real table.
//
// The definitions are not decoration. Each card carries its sentence on hover,
// and the same sentences sit in the "How these are calculated" disclosure, so
// nobody has to guess what "Platform fee" means.

/** The photograph in the empty state: a seller at a laptop, which is the work the steps describe. */
const EMPTY_PHOTO = { src: "/images/photography/auth-main.jpg", width: 800, height: 1200 }

/** The share of orders that came through an affiliate link, in basis points. */
function affiliateShareBps(overview: VendorOverview): number {
  return overview.orders === 0
    ? 0
    : Math.round((overview.affiliateOrders * 10000) / overview.orders)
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
}: {
  range: LagosRange
  /** The Lagos day the page was rendered. Kept for callers that still pass it. */
  today: string
  overview: VendorOverview | null
  series: readonly VendorDailyPoint[]
  topProducts: readonly VendorTopProduct[]
  error?: string | null
  loading?: boolean
}) {
  const fromLabel = formatLagosDate(`${range.from}T12:00:00Z`)
  const toLabel = formatLagosDate(`${range.to}T12:00:00Z`)
  const rangeLabel = `${fromLabel} to ${toLabel}`

  // Six small cards after the feature card. The span of the last one is
  // computed, so a different count cannot leave a hole in the grid.
  const spans = spansFor(6, KPI_COLUMNS_XL.xl)
  const lastSpan = spanClassXl(spans[spans.length - 1])

  const topRevenue = topProducts.reduce((sum, product) => sum + product.grossKobo, 0)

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
              value={formatNaira(overview.vendorNetKobo)}
              rangeLabel={rangeLabel}
            />
            <KpiCard
              metric={VENDOR_METRICS.gross}
              value={formatNaira(overview.grossKobo)}
              icon={Coins}
              tint="blue"
            />
            <KpiCard
              metric={VENDOR_METRICS.orders}
              value={String(overview.orders)}
              icon={Receipt}
              tint="violet"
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
                  <VendorOrdersChart points={series} />
                </div>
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
                    {topProducts.map((product) => (
                      <li key={product.productId} className="flex items-start gap-3">
                        {/* The read returns no cover for a top product, so every row
                            wears the designed placeholder rather than a broken image. */}
                        <span
                          aria-hidden="true"
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-tint-neutral-bg text-tint-neutral-fg"
                        >
                          <Package size="md" />
                        </span>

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
                                className="block h-full rounded-full bg-brand-500"
                                style={{
                                  width: `${topRevenue <= 0 ? 0 : Math.round((product.grossKobo / topRevenue) * 100)}%`,
                                }}
                              />
                            </span>
                            <span className="tabular w-9 shrink-0 text-right text-caption text-text-subtle">
                              {`${topRevenue <= 0 ? 0 : Math.round((product.grossKobo / topRevenue) * 100)}%`}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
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
