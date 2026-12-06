"use client"

import Link from "next/link"

import { NOTIFICATION_BY_KIND } from "@/lib/notifications/catalog"
import { appPath } from "@/lib/notifications/links"
import { absoluteLagos, relativeTime } from "@/lib/notifications/time"
import type { NotificationRow } from "@/lib/notifications/read-types"
import { cn } from "@/lib/utils"

import { NotificationIcon } from "./notification-icon"

// One notification, as a link.
//
// The whole row is the target, which is the point: a person opens a notification
// by clicking the sentence, not a 16px word at the end of it. It is a real <a>
// to the real screen, so it opens in a new tab with the keyboard and shows its
// destination in the status bar like every other link in the product.
//
// Three things are always true:
//   * an unread row carries a dot AND the visually hidden word "Unread", so the
//     state is not colour alone;
//   * the time is relative on screen and absolute on the Lagos clock in the
//     title, so "2 hr ago" can be turned into a fact;
//   * the icon disc is decorative: the title carries the meaning.
//
// `now` is a prop rather than a call to the clock inside the row, so the server
// and the client cannot disagree about what time it is and hydration never
// flickers.

export function NotificationItem({
  row,
  now,
  onActivate,
  className,
}: {
  row: NotificationRow
  now: Date
  /** Called when the row is opened, so the caller can mark it read. */
  onActivate?: (id: string) => void
  className?: string
}) {
  const entry = NOTIFICATION_BY_KIND[row.kind]
  const unread = row.readAt === null
  const relative = relativeTime(row.createdAt, now)

  return (
    <Link
      href={appPath(entry.app, row.href)}
      onClick={() => {
        if (unread) {
          onActivate?.(row.id)
        }
      }}
      data-notification-item=""
      className={cn(
        "focus-ring group flex min-h-control-md items-start gap-3 rounded-control px-2 py-2 transition-colors duration-150 hover:bg-surface-muted",
        className,
      )}
    >
      <NotificationIcon icon={entry.icon} tint={entry.tint} />

      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 text-dense",
              unread ? "font-medium text-foreground" : "text-foreground",
            )}
          >
            {row.title}
          </span>
          {unread ? (
            <span className="mt-1.5 flex items-center gap-1">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-brand-600" />
              <span className="sr-only">Unread</span>
            </span>
          ) : null}
        </span>

        <span className="mt-0.5 block truncate text-small text-text-muted">{row.body}</span>

        <span
          className="mt-1 block text-caption text-text-subtle"
          title={absoluteLagos(row.createdAt)}
        >
          {relative}
        </span>
      </span>
    </Link>
  )
}
