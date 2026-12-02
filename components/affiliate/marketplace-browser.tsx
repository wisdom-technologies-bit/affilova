"use client"

import { useState } from "react"

import { AccessRequestDialog } from "@/components/affiliate/access-request-dialog"
import { LinkCreationDialog } from "@/components/affiliate/link-creation-dialog"
import { MarketplaceCard, MarketplaceCardSkeleton } from "@/components/affiliate/marketplace-card"
import { ErrorNotice } from "@/components/affiliate/status-pill"
import { Check, MagnifyingGlass, Package, Storefront } from "@/components/ds/icons"
import { getMarketplaceAction } from "@/lib/affiliate/read-actions"
import type {
  CategoryOption,
  MarketplaceItem,
  MarketplaceSort,
  Page,
} from "@/lib/affiliate/read-types"
import { productCoverUrl } from "@/lib/affiliate/media"

// The marketplace: one sticky toolbar, a grid of products, and one more page at
// a time.
//
// The first page is rendered on the server and handed in, so the list is real
// content in the HTML. Searching asks the server again; a chip and a select ask
// it as soon as they are pressed, because a filter that needs a second press to
// do anything reads as a broken control. The request, its parameters and the
// action it calls are the same ones this screen always sent.
//
// The toolbar sticks under the 64px topbar so the search and the category chips
// stay reachable while a long grid scrolls. It is full-bleed inside the page
// column, so nothing scrolls past in the 24px gutters beside it.

const SORTS: readonly { value: MarketplaceSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "commission", label: "Highest commission" },
  { value: "price_low", label: "Price: low to high" },
  { value: "price_high", label: "Price: high to low" },
]

const MIN_COMMISSIONS: readonly { value: number; label: string }[] = [
  { value: 0, label: "Any commission" },
  { value: 1000, label: "10% or more" },
  { value: 2000, label: "20% or more" },
  { value: 3000, label: "30% or more" },
  { value: 5000, label: "50% or more" },
]

export interface MarketplaceFilters {
  q: string
  category: string
  minCommissionBps: number
  sort: MarketplaceSort
}

/** True when the filters narrow the list. Sorting is an order, not a filter. */
export function filtersActive(filters: MarketplaceFilters): boolean {
  return filters.q !== "" || filters.category !== "" || filters.minCommissionBps !== 0
}

/** "48 products shown, more available": the count in words, and whether more exist. */
export function resultWords(count: number, hasMore: boolean): string {
  const noun = count === 1 ? "product" : "products"

  return `${count} ${noun} shown${hasMore ? ", more available" : ""}.`
}

const CHIP =
  "focus-ring inline-flex min-h-control-md shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-small font-medium transition-colors duration-150"

/** One category, as a chip. The selected one is filled and carries a tick. */
function CategoryChip({
  selected,
  onClick,
  children,
}: {
  selected: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={
        selected
          ? `${CHIP} border-brand-700 bg-brand-700 text-background`
          : `${CHIP} border-border-control bg-background text-foreground hover:bg-surface-muted`
      }
    >
      {selected ? <Check aria-hidden="true" size="sm" className="shrink-0" /> : null}
      {children}
    </button>
  )
}

/**
 * What a grid says when the filters excluded everything, with the one thing that
 * can change it.
 *
 * The panel is the quiet wash with one of the repository's own photographs, not a
 * grey apology: an empty result is a moment in a search, and the photograph says
 * "there is a shop here" while the sentence says the question was too narrow. The
 * picture is decorative (alt="") and lazy, so it costs a screen reader nothing and
 * a phone nothing until the rest of the page has arrived.
 */
function NoResults({ onClearFilters }: { onClearFilters?: () => void }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-wash-gradient shadow-card">
      <div className="grid md:grid-cols-2">
        <div className="relative aspect-video md:aspect-auto md:h-full">
          <img
            src="/images/photography/shop-interior.jpg"
            alt=""
            width={1200}
            height={800}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>

        <div className="p-6 sm:p-8">
          <p className="flex items-center gap-2 text-h3 text-foreground">
            <Package aria-hidden="true" size="md" className="shrink-0 text-text-muted" />
            No products match these filters
          </p>
          <p className="mt-2 max-w-[46ch] text-dense text-text-muted">
            Try a shorter search, another category, or a lower minimum commission.
          </p>
          {onClearFilters === undefined ? null : (
            <p className="mt-5">
              <button
                type="button"
                onClick={onClearFilters}
                className="focus-ring inline-flex min-h-control-md items-center rounded-control bg-brand-600 px-4 text-dense font-medium text-background transition-colors duration-150 hover:bg-brand-700"
              >
                Clear filters
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * What the marketplace says when there is nothing to filter.
 *
 * This is a different fact from "your search matched nothing": no filter could
 * bring a product back, so there is no Clear filters button and no photograph of
 * a shop to suggest otherwise. It is a calm panel that states the position and
 * how a product gets here, and nothing else.
 */
function NoProductsLive() {
  return (
    <div className="rounded-2xl border border-border bg-wash-gradient p-6 shadow-card sm:p-8">
      <p className="flex items-center gap-2 text-h3 text-foreground">
        <Storefront aria-hidden="true" size="md" className="shrink-0 text-text-muted" />
        No products are live yet
      </p>
      <p className="mt-2 max-w-[52ch] text-dense text-text-muted">
        Products appear here once a vendor publishes one.
      </p>
    </div>
  )
}

export function MarketplaceResults({
  items,
  categories = [],
  cloudName,
  loading = false,
  error = null,
  hasMore = false,
  narrowed = false,
  onLoadMore,
  onGetLink,
  onRequestAccess,
  onClearFilters,
}: {
  items: readonly MarketplaceItem[]
  /** The category list the page already reads, for the chip on each cover. */
  categories?: readonly CategoryOption[]
  cloudName: string | null
  loading?: boolean
  error?: string | null
  hasMore?: boolean
  /**
   * True when a filter is narrowing the list. It is what tells an empty grid
   * apart from an empty marketplace: one is a question with no answer, the other
   * is a shop with nothing in it yet.
   */
  narrowed?: boolean
  onLoadMore?: () => void
  onGetLink?: (item: MarketplaceItem) => void
  onRequestAccess?: (item: MarketplaceItem) => void
  onClearFilters?: () => void
}) {
  if (error !== null) {
    return <ErrorNotice message={error} />
  }

  if (loading && items.length === 0) {
    return <MarketplaceGridSkeleton cards={6} label="Loading the marketplace" />
  }

  if (items.length === 0) {
    return narrowed ? (
      <NoResults onClearFilters={onClearFilters} />
    ) : (
      <NoProductsLive />
    )
  }

  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => (
          <MarketplaceCard
            key={item.productId}
            item={item}
            coverUrl={productCoverUrl(item.coverPublicId, cloudName)}
            categoryName={categories.find((entry) => entry.slug === item.categorySlug)?.name}
            onGetLink={onGetLink}
            onRequestAccess={onRequestAccess}
          />
        ))}
      </ul>

      {loading ? <MarketplaceGridSkeleton cards={3} label="Loading more products" /> : null}

      {hasMore && !loading ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            className="focus-ring inline-flex min-h-control-md items-center rounded-control border border-border-control bg-background px-5 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted"
          >
            Load more
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** The grid of skeleton cards, in the columns the real cards will take. */
export function MarketplaceGridSkeleton({ cards, label }: { cards: number; label: string }) {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        {label}
      </p>

      <ul aria-hidden="true" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: cards }, (_, index) => (
          <MarketplaceCardSkeleton key={index} />
        ))}
      </ul>
    </div>
  )
}

export function MarketplaceBrowser({
  initialPage,
  initialError,
  initialFilters,
  categories,
  cloudName,
  loading: initialLoading = false,
}: {
  initialPage: Page<MarketplaceItem>
  initialError: string | null
  initialFilters: MarketplaceFilters
  categories: readonly CategoryOption[]
  cloudName: string | null
  /** True while the first page is still on its way. */
  loading?: boolean
}) {
  const [items, setItems] = useState<MarketplaceItem[]>([...initialPage.items])
  const [cursor, setCursor] = useState<string | null>(initialPage.nextCursor)
  const [loading, setLoading] = useState(initialLoading)
  const [error, setError] = useState<string | null>(initialError)
  const [applied, setApplied] = useState<MarketplaceFilters>(initialFilters)
  const [draft, setDraft] = useState<MarketplaceFilters>(initialFilters)
  const [creating, setCreating] = useState<MarketplaceItem | null>(null)
  const [requesting, setRequesting] = useState<MarketplaceItem | null>(null)

  async function run(filters: MarketplaceFilters, append: boolean, nextCursor: string | null): Promise<void> {
    setLoading(true)
    setError(null)

    const result = await getMarketplaceAction({
      q: filters.q === "" ? undefined : filters.q,
      category: filters.category === "" ? undefined : filters.category,
      minCommissionBps: filters.minCommissionBps === 0 ? undefined : filters.minCommissionBps,
      sort: filters.sort,
      limit: 20,
      cursor: append && nextCursor !== null ? nextCursor : undefined,
    })

    if (result.ok) {
      setItems((current) => (append ? [...current, ...result.data.items] : result.data.items))
      setCursor(result.data.nextCursor)
      setApplied(filters)
    } else {
      setError(result.error)
    }

    setLoading(false)
  }

  /**
   * Apply a change to the filters.
   *
   * The typed search is carried with it, so what is in the box is always what the
   * grid below is filtered by. The filters that are showing are the ones sent, so
   * a failed request leaves the previous list and its chips in place.
   */
  function apply(patch: Partial<MarketplaceFilters>): void {
    const next: MarketplaceFilters = { ...applied, q: draft.q.trim(), ...patch }

    setDraft(next)
    void run(next, false, null)
  }

  function clearFilters(): void {
    const next: MarketplaceFilters = { q: "", category: "", minCommissionBps: 0, sort: applied.sort }

    setDraft(next)
    void run(next, false, null)
  }

  const narrowed = filtersActive(applied)
  const status = loading
    ? "Searching…"
    : error !== null
      ? ""
      : resultWords(items.length, cursor !== null)

  return (
    <div>
      <form
        aria-label="Filter the marketplace"
        onSubmit={(event) => {
          event.preventDefault()
          apply({})
        }}
        className="sticky top-topbar z-20 -mx-6 border-b border-border bg-background px-6 py-3 xl:py-4"
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-4 xl:gap-6">
          <div className="relative min-w-0 lg:w-64 lg:shrink-0">
            <label htmlFor="marketplace-q" className="sr-only">
              Search products
            </label>
            <input
              id="marketplace-q"
              type="search"
              value={draft.q}
              maxLength={80}
              onChange={(event) => setDraft({ ...draft, q: event.target.value })}
              placeholder="Product or description"
              className="focus-ring h-control-md w-full rounded-control border border-border-control bg-background pl-3 pr-12 text-dense text-foreground placeholder:text-text-subtle"
            />
            <button
              type="submit"
              aria-label="Search products"
              className="focus-ring absolute right-0 top-0 inline-flex h-control-md w-11 items-center justify-center rounded-control text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-foreground"
            >
              <MagnifyingGlass aria-hidden="true" size="sm" />
            </button>
          </div>

          <div role="group" aria-label="Category" className="min-w-0 flex-1">
            <div className="flex gap-2 overflow-x-auto pb-1">
              <CategoryChip selected={applied.category === ""} onClick={() => apply({ category: "" })}>
                All categories
              </CategoryChip>
              {categories.map((category) => (
                <CategoryChip
                  key={category.slug}
                  selected={applied.category === category.slug}
                  onClick={() => apply({ category: category.slug })}
                >
                  {category.name}
                </CategoryChip>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 xl:gap-x-5">
            <span className="flex items-center gap-1.5">
              <label htmlFor="marketplace-min" className="text-small text-text-muted">
                Commission
              </label>
              <select
                id="marketplace-min"
                value={applied.minCommissionBps}
                onChange={(event) => apply({ minCommissionBps: Number(event.target.value) })}
                className="focus-ring h-control-md rounded-control border border-border-control bg-background px-2 text-dense text-foreground"
              >
                {MIN_COMMISSIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </span>

            <span className="flex items-center gap-1.5">
              <label htmlFor="marketplace-sort" className="text-small text-text-muted">
                Sort
              </label>
              <select
                id="marketplace-sort"
                value={applied.sort}
                onChange={(event) => apply({ sort: event.target.value as MarketplaceSort })}
                className="focus-ring h-control-md rounded-control border border-border-control bg-background px-2 text-dense text-foreground"
              >
                {SORTS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </span>

            {narrowed ? (
              <button
                type="button"
                onClick={clearFilters}
                className="focus-ring inline-flex min-h-control-md items-center rounded-control px-1.5 text-small font-medium text-brand-700 underline-offset-4 hover:underline"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </div>

        <p aria-live="polite" className="mt-2 min-h-[18px] text-small text-text-muted">
          {status}
        </p>
      </form>

      <div className="pt-4">
        <MarketplaceResults
          items={items}
          categories={categories}
          cloudName={cloudName}
          loading={loading}
          error={error}
          narrowed={narrowed}
          hasMore={cursor !== null}
          onLoadMore={() => {
            void run(applied, true, cursor)
          }}
          onGetLink={setCreating}
          onRequestAccess={setRequesting}
          onClearFilters={clearFilters}
        />
      </div>

      <LinkCreationDialog
        item={creating}
        coverUrl={creating === null ? null : productCoverUrl(creating.coverPublicId, cloudName)}
        onClose={() => setCreating(null)}
      />

      <AccessRequestDialog
        item={requesting}
        coverUrl={requesting === null ? null : productCoverUrl(requesting.coverPublicId, cloudName)}
        onClose={() => setRequesting(null)}
        onRequested={(productId) => {
          setItems((current) =>
            current.map((item) =>
              item.productId === productId ? { ...item, myAccess: "pending" } : item,
            ),
          )
        }}
      />
    </div>
  )
}
