"use client"

import Link from "next/link"
import { useState } from "react"

import { CopyButton } from "@/components/affiliate/copy-button"
import { LinkActions } from "@/components/affiliate/link-actions"
import { ErrorNotice, StatusPill } from "@/components/affiliate/status-pill"
import { Package } from "@/components/ds/icons"
import { EmptyPanel } from "@/components/ds/empty-panel"
import { shortLinkUrl } from "@/lib/affiliate/links"
import { getLinkStatsAction } from "@/lib/affiliate/read-actions"
import { LINK_STATUS_WORDS, type LinkStat, type Page } from "@/lib/affiliate/read-types"
import { formatCount } from "@/lib/affiliate/definitions"
import { formatNaira } from "@/lib/catalog/money"

// The affiliate's own links, one page at a time.
//
// A link is a row card, not a table row: a 56px thumbnail, the product, the
// small labels that tell two links for the same product apart, the short link in
// a monospace pill with its copy button, and the four numbers the read already
// returned, each with its own label. From 768 the numbers sit to the right of the
// link; at 390 the card stacks into title, link pill, then a 2x2 grid, because a
// four-across row of numbers on a phone is a row nobody can read.
//
// The row actions are the same actions as before, as 44px icon buttons with
// their own accessible names.
//
// The thumbnail is the product's cover at 56px, rounded to the card's corner. The
// URL is built on the server (lib/affiliate/media.ts), so this file never assembles
// one and never sees a public id. When the product has no cover, or the deployment
// has no Cloudinary account, the row draws the designed block instead: the same
// 56px box, so the row does not move, with the package mark the product's own
// category is not drawn as here. Nothing invents a picture the data does not have.
//
// The list is paginated (20 at a time), so the page cannot total these rows and
// shows no totals strip.

function shortUrlFor(link: LinkStat): string {
  return shortLinkUrl(link.alias ?? link.code)
}

/** One small neutral label: the link's own name, or its custom short name. */
function SubLabel({ children }: { children: string }) {
  return (
    <span className="inline-flex max-w-full items-center truncate rounded-full border border-border bg-tint-neutral-bg px-2 py-0.5 text-caption text-tint-neutral-fg">
      {children}
    </span>
  )
}

/** One number on a row, with the word that says what it is. */
function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-text-subtle">{label}</dt>
      <dd className="tabular truncate text-dense font-medium text-foreground">{value}</dd>
    </div>
  )
}

function LinkRow({ link }: { link: LinkStat }) {
  const url = shortUrlFor(link)

  return (
    <li className="min-w-0 rounded-2xl border border-border bg-background shadow-card">
      <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:gap-6">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {link.coverUrl === null ? (
            <span
              aria-hidden="true"
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-tint-neutral-bg text-tint-neutral-fg"
            >
              <Package size="lg" />
            </span>
          ) : (
            <img
              src={link.coverUrl}
              alt=""
              width={56}
              height={56}
              loading="lazy"
              decoding="async"
              className="h-14 w-14 shrink-0 rounded-xl object-cover"
            />
          )}

          <div className="min-w-0 flex-1">
            <h3 className="truncate text-dense font-medium text-foreground" title={link.productTitle}>
              {link.productTitle}
            </h3>

            <ul className="mt-1 flex flex-wrap items-center gap-1.5">
              {link.label === null ? null : (
                <li className="min-w-0">
                  <SubLabel>{link.label}</SubLabel>
                </li>
              )}
              {link.alias === null ? null : (
                <li className="min-w-0">
                  <SubLabel>{link.alias}</SubLabel>
                </li>
              )}
              <li>
                <StatusPill status={link.status} label={LINK_STATUS_WORDS[link.status]} />
              </li>
            </ul>

            <div className="mt-2.5">
              <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-surface-subtle pl-3">
                <code className="truncate font-mono text-caption text-foreground">{url}</code>
                <CopyButton
                  value={url}
                  iconOnly
                  ariaLabel={`Copy link for ${link.productTitle}`}
                  className="border-transparent bg-transparent"
                />
              </span>
            </div>
          </div>
        </div>

        <dl className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-3 md:ml-auto md:grid-cols-4 md:text-right">
          <Figure label="Clicks" value={formatCount(link.clicks)} />
          <Figure label="Unique clicks" value={formatCount(link.uniqueClicks)} />
          <Figure label="Orders" value={formatCount(link.orders)} />
          <Figure label="Commission" value={formatNaira(link.commissionKobo)} />
        </dl>
      </div>

      <div className="flex items-center justify-end border-t border-border px-3 py-1.5">
        <LinkActions link={link} url={url} />
      </div>
    </li>
  )
}

/** Rows at the size of the rows that are coming, so the list does not move. */
function LinkRowSkeletons({ rows, label }: { rows: number; label: string }) {
  const block = "animate-pulse rounded-sm bg-surface-muted"

  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        {label}
      </p>

      <ul aria-hidden="true" className="space-y-3">
        {Array.from({ length: rows }, (_, index) => (
          <li
            key={index}
            className="rounded-2xl border border-border bg-background shadow-card"
          >
            <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:gap-6">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="h-14 w-14 shrink-0 rounded-xl bg-surface-muted" />
                <div className="min-w-0 flex-1">
                  <span className={`block h-4 w-2/3 ${block}`} />
                  <span className={`mt-2 block h-4 w-1/3 rounded-full ${block}`} />
                  <span className={`mt-3 block h-9 w-full max-w-72 rounded-full ${block}`} />
                </div>
              </div>
              <div className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
                {Array.from({ length: 4 }, (_, cell) => (
                  <span key={cell} className={`block h-8 w-16 ${block}`} />
                ))}
              </div>
            </div>
            <div className="flex items-center justify-end border-t border-border px-3 py-1.5">
              <span className={`block h-11 w-32 ${block}`} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function LinksView({
  initialPage,
  initialError,
  from,
  to,
  loading: initialLoading = false,
}: {
  initialPage: Page<LinkStat>
  initialError: string | null
  from: string
  to: string
  /** True while the first page is still on its way. */
  loading?: boolean
}) {
  const [items, setItems] = useState<LinkStat[]>([...initialPage.items])
  const [cursor, setCursor] = useState<string | null>(initialPage.nextCursor)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(initialError)

  async function loadMore(): Promise<void> {
    if (cursor === null || loading) {
      return
    }

    setLoading(true)
    setError(null)

    const result = await getLinkStatsAction({ from, to, limit: 20, cursor })

    if (result.ok) {
      setItems((current) => [...current, ...result.data.items])
      setCursor(result.data.nextCursor)
    } else {
      setError(result.error)
    }

    setLoading(false)
  }

  if (initialLoading) {
    return <LinkRowSkeletons rows={4} label="Loading your links" />
  }

  if (error !== null) {
    return <ErrorNotice message={error} />
  }

  if (items.length === 0) {
    return (
      <EmptyPanel
        headingId="my-links-empty"
        photo={{ src: "/images/photography/auth-main.jpg", width: 800, height: 1200 }}
        heading="Create your first tracked link"
        body="A tracked link is how a click on a product becomes a number you can see here."
        steps={[
          { text: "Find a product you may promote in the marketplace." },
          { text: "Choose Get link on its card and name the link if you want to." },
          { text: "Share the short link. Its clicks, orders and commission appear on this page." },
        ]}
        action={
          <Link
            href="/marketplace"
            className="focus-ring inline-flex min-h-control-md items-center rounded-control bg-brand-600 px-4 text-dense font-medium text-background transition-colors duration-150 hover:bg-brand-700"
          >
            Go to the marketplace
          </Link>
        }
      />
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-small text-text-muted">
        Use Parameters on a row to tag a campaign with s1, s2 and s3.
      </p>

      <ul className="space-y-3">
        {items.map((link) => (
          <LinkRow key={link.linkId} link={link} />
        ))}
      </ul>

      {loading ? <LinkRowSkeletons rows={2} label="Loading more links" /> : null}

      {cursor !== null && !loading ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => {
              void loadMore()
            }}
            className="focus-ring inline-flex min-h-control-md items-center rounded-control border border-border-control bg-background px-5 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted"
          >
            Load more links
          </button>
        </div>
      ) : null}
    </div>
  )
}
