// The merchant overview's loading shapes, at the size of the thing that is coming.
//
// A skeleton is only honest if it has the same dimensions as the layout it
// stands in for: the same four-column grid from 1280 up, the same dark feature
// card in the same place, the same two-thirds and one-third chart row, and the
// same list of rows underneath. Anything else is a page that jumps when the
// numbers land, which is the one thing a loading state exists to prevent.
//
// The blocks are surface-muted, the same grey as a selected row, and they carry
// no border: a skeleton reads as "something is arriving", not as a card with
// nothing in it. Screen readers hear one short sentence instead of the blocks,
// which are hidden.

const BLOCK = "animate-pulse rounded-sm bg-surface-muted"
const FEATURE_BLOCK = "animate-pulse rounded-sm bg-feature-foreground/15"

/** One white KPI card: a label, a disc and a value, in the loaded card's shape. */
function KpiBlock() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col rounded-2xl border border-border bg-background p-4 shadow-card"
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`mt-1 h-3 w-2/3 ${BLOCK}`} />
        <span className={`h-9 w-9 shrink-0 rounded-full ${BLOCK}`} />
      </div>
      <span className={`mt-4 block h-6 w-1/2 ${BLOCK}`} />
    </div>
  )
}

/** The chart card, at the height the chart will be: a title, a sentence, a plot. */
function ChartBlock({ plotClass }: { plotClass: string }) {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col rounded-2xl border border-border bg-background p-4 shadow-card sm:p-5"
    >
      <span className={`block h-4 w-40 max-w-full ${BLOCK}`} />
      <span className={`mt-2 block h-3 w-full max-w-56 ${BLOCK}`} />
      <span className={`mt-4 block w-full ${plotClass} ${BLOCK}`} />
      <span className={`mt-3 block h-3 w-24 ${BLOCK}`} />
    </div>
  )
}

export function SkeletonVendorOverview({ label = "Loading your numbers" }: { label?: string }) {
  return (
    <div aria-busy="true" className="space-y-6">
      <p className="sr-only" role="status">
        {label}
      </p>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div
          aria-hidden="true"
          className="col-span-2 rounded-2xl bg-feature-gradient p-5 shadow-card"
        >
          <span className={`block h-3 w-24 ${FEATURE_BLOCK}`} />
          <span className={`mt-3 block h-9 w-40 ${FEATURE_BLOCK}`} />
          <span className={`mt-3 block h-3 w-full ${FEATURE_BLOCK}`} />
        </div>

        {Array.from({ length: 6 }, (_, index) => (
          <KpiBlock key={index} />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <ChartBlock plotClass="h-56" />
        </div>
        <ChartBlock plotClass="h-40" />
      </div>

      <div
        aria-hidden="true"
        className="rounded-2xl border border-border bg-background p-4 shadow-card sm:p-5"
      >
        <span className={`block h-4 w-32 ${BLOCK}`} />
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="mt-4 flex items-center gap-3">
            <span className={`h-12 w-12 shrink-0 rounded-xl ${BLOCK}`} />
            <div className="min-w-0 flex-1">
              <span className={`block h-3 w-1/2 ${BLOCK}`} />
              <span className={`mt-2 block h-2 w-full ${BLOCK}`} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
