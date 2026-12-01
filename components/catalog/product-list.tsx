"use client"

import Link from "next/link"
import { useState } from "react"

import { listVendorProductsAction } from "@/lib/catalog/actions/vendor"
import type { ProductSummary } from "@/lib/catalog/action-types"
import { PRODUCT_STATUS_TABS, type StatusTab } from "@/lib/catalog/format"
import { EmptyPanel } from "@/components/ds/empty-panel"
import { ProductCard, ProductCardSkeleton } from "@/components/catalog/product-card"

// The vendor's product list: a status filter, a count, and a grid of cards.
//
// The first page is rendered on the server and handed in, so the list is real
// content in the HTML rather than a spinner. Load more is the only thing that
// asks the server again, and it appends the next cursor page.
//
// The count is here rather than in the page header because this is the component
// that knows how many products are on screen: it starts at the first page and
// grows when a page is appended, and a number in the header would have gone stale
// the first time somebody pressed Load more. The read returns no total, so the
// count says what is loaded ("12 products so far") whenever another page exists
// rather than inventing a figure it cannot know.
//
// The tabs are the toolbar, and they are the only filter: the page has no search
// and this pass does not add one.
//
// The grid is one column of horizontal cards at 390, two from 768 and three from
// 1280. The empty state is the designed panel, with a photograph and the steps a
// vendor can actually take today; a filtered tab keeps its own one-line answer,
// because "add your first product" is the wrong advice to somebody looking at
// their rejected list.

/** The photograph in the empty state: a creator's desk, not a picture of money. */
const EMPTY_PHOTO = { src: "/images/photography/dashboard-promo.jpg", width: 1280, height: 720 }

const EMPTY: Record<StatusTab, string> = {
  all: "You have not created a product yet.",
  draft: "No drafts.",
  submitted: "No products are waiting for review.",
  live: "Nothing is live yet.",
  paused: "No paused products.",
  rejected: "No rejected products.",
  archived: "Nothing archived.",
}

function tabHref(tab: StatusTab): string {
  return tab === "all" ? "/products" : `/products?status=${tab}`
}

function countLabel(count: number, more: boolean): string {
  const noun = count === 1 ? "product" : "products"

  return more ? `${count} ${noun} so far` : `${count} ${noun}`
}

export function ProductList({
  status,
  initialItems,
  initialCursor,
  initialError = null,
  loading = false,
  covers = {},
}: {
  status: StatusTab
  initialItems: readonly ProductSummary[]
  initialCursor: string | null
  initialError?: string | null
  /** Draws the grid's own skeleton, for a screen that is waiting on the first page. */
  loading?: boolean
  /**
   * Cover images by product id, for the review pages only.
   *
   * The read returns no cover URL, so the product always draws the designed
   * block; the review fixtures pass a photograph for some products so a
   * screenshot shows both states. No query and no field was added for it.
   */
  covers?: Readonly<Record<string, string>>
}) {
  const [items, setItems] = useState<ProductSummary[]>([...initialItems])
  const [cursor, setCursor] = useState<string | null>(initialCursor)
  const [error, setError] = useState<string | null>(initialError)
  const [fetching, setFetching] = useState(false)

  async function loadMore(): Promise<void> {
    if (cursor === null || fetching) {
      return
    }

    setFetching(true)
    setError(null)

    const result = await listVendorProductsAction({
      cursor,
      ...(status === "all" ? {} : { status }),
    })

    if (result.ok) {
      setItems((current) => [...current, ...result.items])
      setCursor(result.nextCursor)
    } else {
      setError(result.error)
    }

    setFetching(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border">
        <p className="pb-2 text-dense text-text-muted">
          {loading ? (
            <span
              aria-hidden="true"
              className="block h-4 w-24 animate-pulse rounded-sm bg-surface-muted"
            />
          ) : (
            <span className="font-medium text-foreground">
              {countLabel(items.length, cursor !== null)}
            </span>
          )}
        </p>

        <nav aria-label="Product status" className="min-w-0">
          <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {PRODUCT_STATUS_TABS.map((tab) => {
              const current = tab.value === status

              return (
                <li key={tab.value} className="flex">
                  <Link
                    href={tabHref(tab.value)}
                    aria-current={current ? "page" : undefined}
                    className={`focus-ring inline-flex min-h-control-md items-center whitespace-nowrap rounded-t-md px-3 text-small transition-colors duration-150 ${
                      current
                        ? "border-b-2 border-brand-600 font-medium text-foreground"
                        : "border-b-2 border-transparent text-text-muted hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
      </div>

      {error === null ? null : (
        <p
          role="alert"
          className="rounded-2xl border border-danger bg-danger-subtle px-4 py-3 text-dense text-danger"
        >
          {error}
        </p>
      )}

      {loading ? (
        <div aria-busy="true">
          <p className="sr-only" role="status">
            Loading your products
          </p>
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <ProductCardSkeleton key={index} />
            ))}
          </ul>
        </div>
      ) : items.length === 0 && error !== null ? null : items.length === 0 ? (
        status === "all" ? (
          <EmptyPanel
            headingId="products-empty-heading"
            photo={EMPTY_PHOTO}
            heading="Add your first product"
            body="A product is a price, a cover and the file your buyer receives. It can be a draft for as long as you need."
            steps={[
              { text: "Create a product and set its price." },
              { text: "Add a cover image and the file buyers receive." },
              { text: "Publish it, then share the link." },
            ]}
            action={
              <Link
                href="/products/new"
                className="focus-ring inline-flex h-control-md items-center rounded-control bg-brand-600 px-5 text-dense font-medium text-background transition-colors duration-150 hover:bg-brand-700"
              >
                Create a product
              </Link>
            }
          />
        ) : (
          <div className="rounded-2xl border border-border bg-background px-6 py-10 text-center shadow-card">
            <p className="text-dense text-foreground">{EMPTY[status]}</p>
            <p className="mt-1 text-small text-text-muted">
              <Link
                href="/products"
                className="focus-ring rounded-sm font-medium text-brand-700 underline underline-offset-4"
              >
                See every product
              </Link>
            </p>
          </div>
        )
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((product) => (
            <ProductCard key={product.id} product={product} cover={covers[product.id]} />
          ))}
        </ul>
      )}

      {cursor === null ? null : (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => {
              void loadMore()
            }}
            disabled={fetching}
            className="focus-ring inline-flex min-h-control-md items-center rounded-control border border-border-control bg-background px-4 text-small font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted disabled:opacity-50"
          >
            {fetching ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </div>
  )
}
