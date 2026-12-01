import Link from "next/link"

import { PageHeader } from "@/components/ds/page-header"
import { ProductList } from "@/components/catalog/product-list"
import { listVendorProductsAction } from "@/lib/catalog/actions/vendor"
import { statusTabFromParam } from "@/lib/catalog/format"

type SearchParams = Record<string, string | string[] | undefined>

// The vendor's products, one status at a time.
//
// The first page is fetched on the server so the list is in the HTML; the
// "Load more" in ProductList takes over from there with the same cursor the
// action returned.
//
// The header carries the page's one primary action. The count of products is in
// the list rather than here, because the list is what knows how many are on
// screen after a page is appended.

export default async function MerchantProductsPage(props?: {
  searchParams?: Promise<SearchParams>
}) {
  const params = (await props?.searchParams) ?? {}
  const requested = typeof params.status === "string" ? params.status : undefined
  const status = statusTabFromParam(requested)

  const result = await listVendorProductsAction(status === "all" ? {} : { status })

  return (
    <>
      <PageHeader
        title="Products"
        description="Everything you sell, from the first draft to the products in the marketplace."
        actions={
          <Link
            href="/products/new"
            className="focus-ring inline-flex h-control-md items-center rounded-control bg-brand-600 px-5 text-dense font-medium text-background transition-colors duration-150 hover:bg-brand-700"
          >
            New product
          </Link>
        }
      />

      <div className="mt-6">
        <ProductList
          key={status}
          status={status}
          initialItems={result.ok ? result.items : []}
          initialCursor={result.ok ? result.nextCursor : null}
          initialError={result.ok ? null : result.error}
        />
      </div>
    </>
  )
}
