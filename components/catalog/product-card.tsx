import Link from "next/link"

import {
  Archive,
  CheckCircle,
  Clock,
  Package,
  PauseCircle,
  PencilLine,
  WarningCircle,
  type IconComponent,
} from "@/components/ds/icons"
import { formatLagosDate, productStatusLabel } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"
import type { ProductStatus, ProductSummary } from "@/lib/catalog/action-types"

// One product, as a card: its cover, its status, its title and its price.
//
// The card is the whole click target and the title is the link, stretched over
// the card with a ::after overlay, so a pointer anywhere on it opens the product
// and a keyboard still reaches one obvious link. The two actions in the footer sit
// above that overlay, so Edit and View are their own targets with their own
// accessible names rather than two more links competing with the title.
//
// The status is a word and an icon on a tint, in that order: the tint is the third
// signal after the word, so the chip still reads in a screenshot, in greyscale,
// and to somebody who cannot tell the shades apart.
//
// A product with no cover gets a designed block rather than a broken image. This
// list's read returns no cover URL at all today, so every card draws that block:
// the shape is here for the day the read carries one, and the fallback is what a
// vendor sees until then.
//
// At 390 the card lies on its side, cover on the left, because a 16:10 cover on a
// one-column grid would push every title below the fold. From 768 it is a card
// again, three to a row from 1280.
//
// It lifts 2px under a pointer and steps its shadow up, and both are removed when
// the person has asked their system for less motion.

const STATUS_CHIP: Record<ProductStatus, { icon: IconComponent; className: string }> = {
  live: { icon: CheckCircle, className: "bg-tint-green-bg text-tint-green-fg" },
  draft: { icon: PencilLine, className: "bg-tint-neutral-bg text-tint-neutral-fg" },
  submitted: { icon: Clock, className: "bg-tint-blue-bg text-tint-blue-fg" },
  paused: { icon: PauseCircle, className: "bg-tint-amber-bg text-tint-amber-fg" },
  rejected: { icon: WarningCircle, className: "bg-danger-subtle text-danger" },
  archived: { icon: Archive, className: "bg-tint-neutral-bg text-tint-neutral-fg" },
}

/** The status of a product: an icon and a word, on its own tint. */
export function ProductStatusChip({ status }: { status: ProductStatus }) {
  const chip = STATUS_CHIP[status] ?? STATUS_CHIP.draft
  const Icon = chip.icon

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-medium ${chip.className}`}
    >
      <Icon aria-hidden="true" size="sm" className="shrink-0" />
      {productStatusLabel(status)}
    </span>
  )
}

// 44px tall, not 36: these sit inside a card whose whole surface is a link, and
// a thumb aiming for "View" must not land on the card instead.
const ACTION =
  "focus-ring inline-flex min-h-control-md items-center rounded-control px-3 text-small font-medium transition-colors duration-150"

export function ProductCard({
  product,
  cover,
}: {
  product: ProductSummary
  /**
   * A cover image for this product, or undefined for the designed block.
   *
   * The list's read returns no cover URL, so in the product this is always
   * undefined and every card draws the block. The review fixtures pass one of the
   * repository's own photographs for a few products so a screenshot shows both
   * states side by side.
   */
  cover?: string
}) {
  const rejected = product.status === "rejected" ? product.rejectReason : null

  return (
    <li className="group relative flex min-w-0 gap-3 rounded-2xl border border-border bg-background p-3 shadow-card transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-card-hover motion-reduce:transform-none md:flex-col md:gap-0">
      {/* The frame is a fixed box at every width. In the row layout it used to take
          its height from the image once the image arrived, which moved the card a
          few pixels; a square frame of the same 96px width cannot move. */}
      <div className="relative aspect-square w-24 shrink-0 overflow-hidden rounded-xl bg-tint-neutral-bg md:aspect-[16/10] md:w-full">
        {cover === undefined ? (
          <span
            aria-hidden="true"
            className="flex h-full w-full items-center justify-center text-tint-neutral-fg"
          >
            <Package size="lg" />
          </span>
        ) : (
          <img
            src={cover}
            alt=""
            width={640}
            height={400}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col md:mt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ProductStatusChip status={product.status} />
          <p className="tabular text-dense font-medium text-foreground">
            {formatNaira(product.priceKobo)}
          </p>
        </div>

        <h3 className="mt-2 truncate text-dense font-medium text-foreground" title={product.title}>
          <Link
            href={`/products/${product.id}`}
            className="focus-ring rounded-sm underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:underline"
          >
            {product.title}
          </Link>
        </h3>

        <p className="mt-1 text-caption text-text-subtle">
          {`Updated ${formatLagosDate(product.updatedAt)}`}
        </p>

        {rejected === null || rejected === "" ? null : (
          <p className="mt-2 line-clamp-2 text-caption text-danger">{rejected}</p>
        )}

        <div className="relative z-10 mt-3 flex items-center gap-1 md:mt-auto md:pt-3">
          <Link
            href={`/products/${product.id}#details`}
            aria-label={`Edit ${product.title}`}
            className={`${ACTION} text-foreground hover:bg-surface-muted`}
          >
            Edit
          </Link>
          <Link
            href={`/products/${product.id}`}
            aria-label={`View ${product.title}`}
            className={`${ACTION} text-brand-700 hover:bg-brand-50`}
          >
            View
          </Link>
        </div>
      </div>
    </li>
  )
}

/** A card at the size of the card that is coming, so the grid does not move. */
export function ProductCardSkeleton() {
  const block = "animate-pulse rounded-sm bg-surface-muted"

  return (
    <li
      aria-hidden="true"
      className="flex min-w-0 gap-3 rounded-2xl border border-border bg-background p-3 shadow-card md:flex-col md:gap-0"
    >
      <div className={`w-24 shrink-0 rounded-xl md:aspect-[16/10] md:w-full ${block}`} />

      <div className="flex min-w-0 flex-1 flex-col md:mt-3">
        <div className="flex items-center justify-between gap-2">
          <span className={`h-5 w-16 rounded-full ${block}`} />
          <span className={`h-4 w-16 ${block}`} />
        </div>
        <span className={`mt-3 block h-4 w-3/4 ${block}`} />
        <span className={`mt-2 block h-3 w-24 ${block}`} />
        <div className="mt-3 flex items-center gap-2 md:mt-auto md:pt-3">
          <span className={`h-8 w-14 ${block}`} />
          <span className={`h-8 w-14 ${block}`} />
        </div>
      </div>
    </li>
  )
}
