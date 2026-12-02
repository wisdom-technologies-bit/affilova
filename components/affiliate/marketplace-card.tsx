import Link from "next/link"

import { categoryTintClasses, categoryVisual } from "@/components/affiliate/category-visual"
import {
  CheckCircle,
  Clock,
  Hourglass,
  Lock,
  Prohibit,
  ProhibitInset,
  type IconComponent,
} from "@/components/ds/icons"
import { earningsPerSaleSentence } from "@/lib/affiliate/earnings"
import { formatBpsPercent } from "@/lib/affiliate/definitions"
import {
  APPROVAL_WORDS,
  accessExplanation,
  type AffiliateApproval,
  type MarketplaceAccess,
  type MarketplaceItem,
} from "@/lib/affiliate/read-types"
import { formatNaira } from "@/lib/catalog/money"

// One product in the marketplace: its cover, what it is, who sells it, what it
// pays, and what this affiliate may do about it.
//
// The card is a catalogue entry, not a form: a 16:10 photograph on top, then the
// title, the vendor, one line of description, the commission, the price with the
// access chip beside it, and a single action. Nothing on it is invented. The price
// is the stored price, the percentage is the stored commission, and the figure
// under the percentage is those two multiplied by lib/affiliate/earnings, which
// rounds down and says so in words.
//
// The commission is the card's one big number, and it is set as type rather than
// boxed in a chip: the percentage at display-sm in brand-700, the word
// "commission" small beside it, and the earning in one line under it. A tinted
// panel around a 36px figure competed with the photograph above it, so the strip
// is now a plain row with a hairline rule that separates the description from the
// numbers.
//
// The action depends on two stored facts and nothing else: the product's approval
// mode and this affiliate's own access row. Blocked and declined show the
// sentence that explains them and no button, because there is nothing the
// affiliate can press to change a vendor's decision.
//
// Every state is a word and an icon on a tint, never a colour on its own: the
// chip still reads in greyscale, in a screenshot and to a screen reader. The card
// lifts 2px and steps its shadow up under a pointer, and both are removed when
// the person has asked their system for less motion.

/** How one stored state reads: a word, an icon and the tint it sits on. */
interface AccessChip {
  key: string
  label: string
  icon: IconComponent
  className: string
}

// The six states a card can be in, in the order a person meets them: open to
// everyone, then a request that has not been made, then the three answers, then
// the one that is not an answer at all.
const CHIPS = {
  open: {
    key: "open",
    label: "Open to all",
    icon: CheckCircle,
    className: "border-tint-green-fg/25 bg-tint-green-bg text-tint-green-fg",
  },
  approval: {
    key: "approval",
    label: "Needs approval",
    icon: Hourglass,
    className: "border-tint-amber-fg/25 bg-tint-amber-bg text-tint-amber-fg",
  },
  invite: {
    key: "invite",
    label: "Invite only",
    icon: Lock,
    className: "border-tint-violet-fg/25 bg-tint-violet-bg text-tint-violet-fg",
  },
  approved: {
    key: "approved",
    label: "Approved",
    icon: CheckCircle,
    className: "border-tint-green-fg/25 bg-tint-green-bg text-tint-green-fg",
  },
  pending: {
    key: "pending",
    label: "Request pending",
    icon: Clock,
    className: "border-tint-amber-fg/25 bg-tint-amber-bg text-tint-amber-fg",
  },
  declined: {
    key: "declined",
    label: "Declined",
    icon: ProhibitInset,
    className: "border-tint-neutral-fg/25 bg-tint-neutral-bg text-tint-neutral-fg",
  },
  blocked: {
    key: "blocked",
    label: "Blocked",
    icon: Prohibit,
    className: "border-danger/25 bg-danger-subtle text-danger",
  },
} as const satisfies Record<string, AccessChip>

export type AccessChipKey = keyof typeof CHIPS

/**
 * Which chip a product shows.
 *
 * The affiliate's own row wins over the product's mode: once a vendor has
 * approved, declined or blocked somebody, that answer is the state, and "open to
 * all" would be a second, contradictory label on the same card.
 */
export function accessChipFor(item: {
  affiliateApproval: AffiliateApproval
  myAccess: MarketplaceAccess
}): AccessChip {
  if (item.myAccess === "approved") {
    return CHIPS.approved
  }

  if (item.myAccess === "pending") {
    return CHIPS.pending
  }

  if (item.myAccess === "rejected") {
    return CHIPS.declined
  }

  if (item.myAccess === "blocked") {
    return CHIPS.blocked
  }

  return CHIPS[item.affiliateApproval]
}

/** The access state, as a word, an icon and a tint. */
export function AccessChipView({ chip }: { chip: AccessChip }) {
  const Icon = chip.icon

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-caption font-medium ${chip.className}`}
    >
      <Icon aria-hidden="true" size="sm" className="shrink-0" />
      {chip.label}
    </span>
  )
}

/** The initials a vendor is drawn with, from the name the read returned. */
export function vendorInitials(name: string): string {
  const letters = name
    .split(/[\s.&_-]+/)
    .filter((part) => part !== "")
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")

  return letters === "" ? "?" : letters
}

/** "2 links", "1 link", "No links": the count the read already returned. */
function linkCountWords(count: number): string {
  if (count === 0) {
    return "No links"
  }

  return count === 1 ? "1 link" : `${count} links`
}

// 44px tall, not 36: this is the one action on the card and it is the thing a
// thumb aims for on a phone.
const ACTION =
  "focus-ring inline-flex min-h-control-md w-full items-center justify-center rounded-control px-4 text-dense font-medium transition-colors duration-150"

/**
 * What a product with no cover is drawn as.
 *
 * A photograph says what a product looks like; this says what kind of product it
 * is, in the same 16:10 box: the category's tint, the category's mark in a white
 * disc, and the category's name. The mark and the tint come from
 * `category-visual.ts`, so Books is the same green on every card and a category
 * the map has not been taught still gets a stable tint of its own.
 *
 * It is decorative. The card's title is what the product is, and the category
 * name is already on the card as a chip when there is a photograph, so this is
 * `aria-hidden` and a screen reader hears the product once.
 */
export function CategoryPlaceholder({
  categorySlug,
  categoryName,
}: {
  categorySlug: string
  categoryName: string | undefined
}) {
  const name = categoryName ?? ""
  const visual = categoryVisual(categorySlug, name)
  const tint = categoryTintClasses(visual.tint)
  const Icon = visual.icon

  return (
    <span
      aria-hidden="true"
      className={`flex h-full w-full flex-col items-center justify-center gap-2.5 ${tint.panel}`}
    >
      <span
        className={`flex h-16 w-16 items-center justify-center rounded-full bg-background shadow-card ${tint.mark}`}
      >
        <Icon size="lg" />
      </span>

      {name === "" ? null : (
        <span className={`max-w-[80%] truncate text-caption font-medium ${tint.mark}`}>{name}</span>
      )}
    </span>
  )
}

export function MarketplaceCard({
  item,
  coverUrl,
  categoryName,
  onGetLink,
  onRequestAccess,
}: {
  item: MarketplaceItem
  coverUrl: string | null
  /**
   * The category's name, from the list the page already reads. The item carries
   * only the slug, and a slug is not a word to put on a card.
   */
  categoryName?: string
  onGetLink?: (item: MarketplaceItem) => void
  onRequestAccess?: (item: MarketplaceItem) => void
}) {
  const canPromote = item.affiliateApproval === "open" || item.myAccess === "approved"
  const explanation = accessExplanation(item.myAccess)
  const chip = accessChipFor(item)
  const earnings = earningsPerSaleSentence(item.priceKobo, item.commissionBps)

  return (
    <li className="group relative flex min-w-0 flex-col rounded-2xl border border-border bg-background shadow-card transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-card-hover motion-reduce:transform-none">
      {/* The frame is a fixed 16:10 box at every width, so the grid does not move
          when a cover arrives, and a product with no cover gets a designed block
          that carries its category rather than a grey box. */}
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-t-2xl bg-tint-neutral-bg">
        {coverUrl === null ? (
          <CategoryPlaceholder categorySlug={item.categorySlug} categoryName={categoryName} />
        ) : (
          <img
            src={coverUrl}
            alt=""
            width={400}
            height={250}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        )}

        {/* The chip names the category over a photograph. The placeholder already
            prints the name, so it would be the same word twice. */}
        {coverUrl === null || categoryName === undefined ? null : (
          <span className="absolute bottom-2 left-2 inline-flex items-center rounded-full bg-tint-neutral-bg px-2.5 py-0.5 text-caption font-medium text-tint-neutral-fg">
            {categoryName}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col p-4">
        <h3 className="min-h-control-md text-dense font-medium text-foreground" title={item.title}>
          <Link
            href={`/p/${item.slug}`}
            className="focus-ring line-clamp-2 rounded-sm py-0.5 underline-offset-4 hover:underline"
          >
            {item.title}
          </Link>
        </h3>

        <p className="mt-1.5 flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-caption font-medium text-brand-700"
          >
            {vendorInitials(item.vendorName)}
          </span>
          <span className="truncate text-caption text-text-muted">{item.vendorName}</span>
        </p>

        <p className="mt-2 line-clamp-2 text-small text-text-muted">{item.shortDescription}</p>

        {/* The card's one big number. A hairline rule above it, not a tinted box:
            the percentage is the figure and the words around it are the label. */}
        <div className="mt-3 border-t border-border pt-3">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
            <span className="tabular text-display-sm text-brand-700">
              {formatBpsPercent(item.commissionBps)}
            </span>
            <span className="text-caption font-medium text-brand-700">commission</span>
          </p>

          {earnings === null ? null : (
            <p className="mt-1 text-small text-text-muted">{earnings}</p>
          )}
        </div>

        {/* Price on the left, the access state on the right, on one line: the two
            things a person compares across cards without reading the rest. */}
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="tabular text-h3 text-foreground">
            <span className="sr-only">Price: </span>
            {formatNaira(item.priceKobo)}
          </p>
          <span className="shrink-0">
            <AccessChipView chip={chip} />
          </span>
        </div>

        <p className="mt-1 text-caption text-text-subtle">{linkCountWords(item.myLinkCount)}</p>

        <div className="mt-auto space-y-2 pt-3">
          {item.myAccess === "none" ? null : (
            <p className="text-caption text-text-subtle">{APPROVAL_WORDS[item.affiliateApproval]}</p>
          )}

          {explanation === null ? null : (
            <p className="text-small text-foreground">{explanation}</p>
          )}

          {item.myAccess === "pending" ? (
            <p className="text-small text-text-muted">
              The vendor has your request. You can create a link once they approve it.
            </p>
          ) : null}

          {item.myAccess === "none" && item.affiliateApproval === "invite" ? (
            <p className="text-small text-text-muted">
              This product is invite only. Ask the vendor for an invitation link.
            </p>
          ) : null}

          {canPromote ? (
            <button
              type="button"
              onClick={() => onGetLink?.(item)}
              className={`${ACTION} bg-brand-600 text-background hover:bg-brand-700`}
            >
              Get link
            </button>
          ) : null}

          {!canPromote && item.myAccess === "none" && item.affiliateApproval === "approval" ? (
            <button
              type="button"
              onClick={() => onRequestAccess?.(item)}
              className={`${ACTION} border border-border-control bg-background text-foreground hover:bg-surface-muted`}
            >
              Request access
            </button>
          ) : null}
        </div>
      </div>
    </li>
  )
}

/**
 * A card at the size of the card that is coming: the same 16:10 cover, the same
 * blocks of body text, the same commission block, the same price row and the same
 * button. The grid does not move when the products land.
 *
 * The cover block pulses on a tint rather than sitting there as a grey box, so a
 * waiting grid still reads as a grid of products rather than a wireframe.
 */
export function MarketplaceCardSkeleton() {
  const block = "animate-pulse rounded-sm bg-surface-muted"

  return (
    <li
      aria-hidden="true"
      className="flex min-w-0 flex-col rounded-2xl border border-border bg-background shadow-card"
    >
      <div className="aspect-[16/10] w-full animate-pulse rounded-t-2xl bg-tint-neutral-bg" />

      <div className="flex min-w-0 flex-1 flex-col p-4">
        <span className={`block h-4 w-3/4 ${block}`} />
        <span className={`mt-2 block h-4 w-1/2 ${block}`} />
        <span className={`mt-2 block h-3 w-2/5 ${block}`} />
        <span className={`mt-2 block h-3 w-full ${block}`} />
        <span className={`mt-1.5 block h-3 w-2/3 ${block}`} />

        <div className="mt-3 border-t border-border pt-3">
          <span className={`block h-9 w-24 ${block}`} />
          <span className={`mt-2 block h-3 w-3/5 ${block}`} />
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <span className={`block h-5 w-20 ${block}`} />
          <span className={`block h-6 w-24 rounded-full ${block}`} />
        </div>

        <span className={`mt-1.5 block h-3 w-16 ${block}`} />
        <span className={`mt-auto block h-11 w-full rounded-control ${block}`} />
      </div>
    </li>
  )
}
