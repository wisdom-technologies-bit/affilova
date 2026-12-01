// Loading shapes.
//
// A skeleton is a placeholder with the size of the thing that is coming, so the
// page does not jump when the data arrives. That is why the shapes here are not
// decorative: the KPI row is the same two-by-four grid with the same dark feature
// card in the same place, the chart card is the same height as the chart, and the
// table has the same header band and the same row height. Nothing moves when the
// numbers land, which is what keeps the cumulative layout shift at zero.
//
// The blocks are surface-muted, the same grey as a selected row, and they carry
// no border: a skeleton should read as "something is arriving", not as a card
// with nothing in it. Screen readers hear one short sentence instead of the
// blocks, which are hidden.

const BLOCK = "animate-pulse rounded-sm bg-surface-muted"
const FEATURE_BLOCK = "animate-pulse rounded-sm bg-feature-foreground/15"

export function SkeletonRows({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div aria-busy="true" className="space-y-2">
      <p className="sr-only" role="status">
        {label}
      </p>

      <div aria-hidden="true" className="overflow-hidden rounded-2xl border border-border bg-background shadow-card">
        <div className="flex items-center gap-4 border-b border-border bg-surface-muted px-3 py-2">
          <span className={`h-3 w-1/4 ${BLOCK}`} />
          <span className={`ml-auto h-3 w-1/6 ${BLOCK}`} />
          <span className={`h-3 w-1/6 ${BLOCK}`} />
          <span className={`h-3 w-1/6 ${BLOCK}`} />
        </div>

        {Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            className="flex items-center gap-4 border-b border-border px-3 py-2.5 last:border-b-0"
          >
            <span className={`h-3 w-1/4 ${BLOCK}`} />
            <span className={`ml-auto h-3 w-1/6 ${BLOCK}`} />
            <span className={`h-3 w-1/6 ${BLOCK}`} />
            <span className={`h-3 w-1/6 ${BLOCK}`} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function SkeletonCards({ cards = 3, label = "Loading" }: { cards?: number; label?: string }) {
  return (
    <div aria-busy="true" className="space-y-2">
      <p className="sr-only" role="status">
        {label}
      </p>
      {Array.from({ length: cards }, (_, index) => (
        <div key={index} aria-hidden="true" className="rounded-2xl border border-border bg-background px-4 py-4 shadow-card">
          <span className={`block h-3 w-1/2 ${BLOCK}`} />
          <span className={`mt-3 block h-3 w-3/4 ${BLOCK}`} />
          <span className={`mt-2 block h-3 w-1/3 ${BLOCK}`} />
        </div>
      ))}
    </div>
  )
}

/**
 * The eight KPI cards, in the shape they will be: the feature card spanning both
 * columns of a phone and two of a desktop, and seven white cards after it.
 */
export function SkeletonKpis({
  cards = 8,
  feature = false,
  label = "Loading the numbers",
}: {
  cards?: number
  /** Draws the dark feature card first, for a page that will have one. */
  feature?: boolean
  label?: string
}) {
  const others = feature ? Math.max(0, cards - 1) : cards

  return (
    <div aria-busy="true" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <p className="sr-only" role="status">
        {label}
      </p>

      {feature ? (
        <div aria-hidden="true" className="col-span-2 rounded-2xl bg-feature-gradient p-5 shadow-card">
          <span className={`block h-3 w-24 ${FEATURE_BLOCK}`} />
          <span className={`mt-3 block h-9 w-40 ${FEATURE_BLOCK}`} />
          <span className={`mt-3 block h-3 w-full ${FEATURE_BLOCK}`} />
        </div>
      ) : null}

      {Array.from({ length: others }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="flex flex-col rounded-2xl border border-border bg-background p-4 shadow-card"
        >
          <div className="flex items-start justify-between gap-3">
            <span className={`mt-1 h-3 w-2/3 ${BLOCK}`} />
            <span className={`h-9 w-9 shrink-0 rounded-full ${BLOCK}`} />
          </div>
          <span className={`mt-4 block h-6 w-1/2 ${BLOCK}`} />
        </div>
      ))}
    </div>
  )
}

/** The chart card, at the height the chart will be. */
export function SkeletonChart({ label = "Loading the chart" }: { label?: string }) {
  return (
    <div aria-busy="true" className="rounded-2xl border border-border bg-background p-4 shadow-card sm:p-5">
      <p className="sr-only" role="status">
        {label}
      </p>
      <div aria-hidden="true">
        <span className={`block h-4 w-40 max-w-full ${BLOCK}`} />
        <span className={`mt-2 block h-3 w-full max-w-64 ${BLOCK}`} />
        <span className={`mt-3 block h-52 w-full ${BLOCK}`} />
        <div className="mt-2 flex justify-between">
          <span className={`h-3 w-16 ${BLOCK}`} />
          <span className={`h-3 w-16 ${BLOCK}`} />
        </div>
      </div>
    </div>
  )
}
