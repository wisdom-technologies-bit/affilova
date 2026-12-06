"use client"

import { useRef, type KeyboardEvent } from "react"
import Link from "next/link"

import { Skeleton } from "@/components/ui/skeleton"
import { isArrowKey, nextIndex } from "@/lib/notifications/focus"
import type { NotificationRow } from "@/lib/notifications/read-types"
import { groupByDay } from "@/lib/notifications/time"
import { cn } from "@/lib/utils"

import { NotificationItem } from "./notification-item"

// The bell's panel: the notification centre in miniature.
//
// It is presentational on purpose. Every state it can be in is a prop, so the
// whole thing can be rendered and asserted in a test without a browser, a timer
// or a network: loading, error, empty, a list with unread rows, and the Unread
// tab. The bell owns the data; this owns the drawing.
//
// The structure is a small tab set (All, Unread) over one region, because that is
// exactly what it is: two views of the same list. The tabs are plain buttons with
// role="tab" and aria-selected rather than a component library's tabs, so the
// keyboard rule (left and right move between them) is written here and can be
// read here.
//
// The rows are grouped Today and Earlier, and each group's heading is a real
// heading so a screen reader can jump between them.

export type PanelTab = "all" | "unread"
export type PanelStatus = "loading" | "ready" | "error"

export interface NotificationPanelProps {
  status: PanelStatus
  rows: readonly NotificationRow[]
  tab: PanelTab
  onTabChange: (tab: PanelTab) => void
  onMarkAll: () => void
  onMarkRead: (id: string) => void
  onRetry: () => void
  /** The moment the relative times are measured from. */
  now: Date
  /** Something new arrived, announced politely once. */
  announcement: string
  /** A write is in flight: the mark-all button says so and is disabled. */
  busy: boolean
  className?: string
}

const TAB_LABELS: Record<PanelTab, string> = {
  all: "All",
  unread: "Unread",
}

const SKELETON_ROWS = [0, 1, 2]

function EmptyPanel(): React.JSX.Element {
  return (
    <div className="mx-4 my-4 rounded-card bg-wash-gradient px-4 py-8 text-center">
      <p className="text-dense font-medium text-foreground">Nothing here yet</p>
      <p className="mt-1 text-small text-text-muted">
        Sales, payouts and review decisions show up here as they happen.
      </p>
    </div>
  )
}

function LoadingPanel(): React.JSX.Element {
  return (
    <div className="space-y-1 px-2 py-2" aria-busy="true" aria-live="off">
      {SKELETON_ROWS.map((row) => (
        <div key={row} className="flex min-h-[64px] items-start gap-3 px-2 py-2">
          <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2 py-1">
            <Skeleton className="h-3.5 w-3/4 rounded-sm" />
            <Skeleton className="h-3 w-full rounded-sm" />
          </div>
        </div>
      ))}
    </div>
  )
}

function ErrorPanel({ onRetry }: { onRetry: () => void }): React.JSX.Element {
  return (
    <div className="mx-4 my-4 rounded-card border border-border px-4 py-6 text-center">
      <p className="text-dense font-medium text-foreground">Could not load notifications</p>
      <p className="mt-1 text-small text-text-muted">Check your connection and try again.</p>
      <button
        type="button"
        onClick={onRetry}
        className="focus-ring mt-3 inline-flex min-h-control-md items-center justify-center rounded-md border border-border-control bg-background px-4 text-dense font-medium text-foreground hover:bg-surface-muted"
      >
        Try again
      </button>
    </div>
  )
}

export function NotificationPanel({
  status,
  rows,
  tab,
  onTabChange,
  onMarkAll,
  onMarkRead,
  onRetry,
  now,
  announcement,
  busy,
  className,
}: NotificationPanelProps) {
  const listRef = useRef<HTMLDivElement>(null)

  const visible = tab === "unread" ? rows.filter((row) => row.readAt === null) : rows
  const groups = groupByDay(visible, now)
  const unread = rows.filter((row) => row.readAt === null).length

  function handleTabKeys(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return
    }

    event.preventDefault()
    onTabChange(tab === "all" ? "unread" : "all")

    const next = event.currentTarget.querySelector<HTMLElement>('[aria-selected="true"]')
    next?.focus()
  }

  // The arrows move between rows and wrap, which is what every menu and palette
  // in this product does. Tab still leaves the panel, because these are links.
  function handleListKeys(event: KeyboardEvent<HTMLDivElement>): void {
    if (!isArrowKey(event.key)) {
      return
    }

    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-notification-item]") ?? [],
    )

    if (items.length === 0) {
      return
    }

    event.preventDefault()

    const current = items.findIndex((item) => item === document.activeElement)
    const target = nextIndex(current, items.length, event.key)

    if (target !== null) {
      items[target]?.focus()
    }
  }

  return (
    <div className={cn("flex max-h-[min(70vh,34rem)] flex-col", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="text-dense font-medium text-foreground">Notifications</h2>
        <button
          type="button"
          onClick={onMarkAll}
          disabled={busy || unread === 0}
          className="focus-ring -mr-1 inline-flex min-h-control-md items-center rounded-sm px-1 text-small font-medium text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-text-subtle disabled:no-underline"
        >
          Mark all as read
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Notification filters"
        onKeyDown={handleTabKeys}
        className="flex gap-1 px-4 pt-3"
      >
        {(["all", "unread"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls="notification-panel-list"
            id={`notification-tab-${value}`}
            tabIndex={tab === value ? 0 : -1}
            onClick={() => onTabChange(value)}
            className={cn(
              "focus-ring inline-flex min-h-control-md items-center rounded-sm px-3 text-small font-medium transition-colors duration-150",
              tab === value
                ? "bg-surface-muted text-foreground"
                : "text-text-muted hover:text-foreground",
            )}
          >
            {TAB_LABELS[value]}
            {value === "unread" && unread > 0 ? (
              <span className="ml-1 text-caption text-text-subtle">{unread}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div
        id="notification-panel-list"
        role="tabpanel"
        aria-labelledby={`notification-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
      >
        {status === "loading" ? <LoadingPanel /> : null}
        {status === "error" ? <ErrorPanel onRetry={onRetry} /> : null}
        {status === "ready" && visible.length === 0 ? <EmptyPanel /> : null}

        {status === "ready" && visible.length > 0 ? (
          <div ref={listRef} onKeyDown={handleListKeys}>
            {groups.map((group) => (
              <div key={group.label} className="mb-1">
                <h3 className="px-2 pb-1 pt-2 text-caption font-medium text-text-subtle">
                  {group.label}
                </h3>
                <div className="space-y-0.5">
                  {group.rows.map((row) => (
                    <NotificationItem
                      key={row.id}
                      row={row}
                      now={now}
                      onActivate={onMarkRead}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="border-t border-border px-4 py-2">
        <Link
          href="/notifications"
          className="focus-ring inline-flex min-h-control-md items-center text-small font-medium text-brand-700 hover:underline"
        >
          See all notifications
        </Link>
      </div>

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}
