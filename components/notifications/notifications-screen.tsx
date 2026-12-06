"use client"

import { useCallback, useMemo, useState } from "react"

import { Switch } from "@/components/ui/switch"
import {
  listNotificationsAction,
  markNotificationsReadAction,
  saveNotificationPreferenceAction,
} from "@/lib/notifications/actions"
import { NOTIFICATION_GROUPS, type NotificationKind } from "@/lib/notifications/catalog"
import type {
  NotificationPage,
  NotificationPreference,
  NotificationRow,
} from "@/lib/notifications/read-types"
import { groupByDay } from "@/lib/notifications/time"
import { cn } from "@/lib/utils"

import { NotificationItem } from "./notification-item"

// The full notification centre, on every one of the four hosts.
//
// The same component is rendered at /notifications by the affiliate, merchant,
// account and admin shells, because it is the same page: the rows are the
// caller's own, and the kinds offered are the ones their roles can receive. A
// vendor who also holds affiliate sees both lists and nothing else.
//
// Four states, all of them real:
//   * loading, with a skeleton the size of a row so the page does not jump;
//   * empty, which says what will appear here rather than "no data";
//   * error, with a retry that re-asks;
//   * ready, grouped Today and Earlier, with a cursor and "Load more".
//
// Marking read happens per row and for all of them, and the count in the header
// moves from the answer, so nothing needs a reload.

export type Filter = "all" | "unread"

export interface NotificationsScreenProps {
  initial: NotificationPage
  preferences: readonly NotificationPreference[]
  /** The moment the relative times are measured from, from the server. */
  nowIso: string
}

const PAGE_SIZE = 20

function SkeletonRow(): React.JSX.Element {
  return (
    <div className="flex min-h-[72px] items-start gap-3 border-b border-border px-4 py-4">
      <div className="h-8 w-8 shrink-0 rounded-full bg-surface-muted" />
      <div className="min-w-0 flex-1 space-y-2 py-1">
        <div className="h-3.5 w-2/5 rounded-sm bg-surface-muted" />
        <div className="h-3 w-3/4 rounded-sm bg-surface-muted" />
      </div>
    </div>
  )
}

export function NotificationsScreen({ initial, preferences, nowIso }: NotificationsScreenProps) {
  const now = useMemo(() => new Date(nowIso), [nowIso])

  const [rows, setRows] = useState<readonly NotificationRow[]>(initial.items)
  const [cursor, setCursor] = useState<string | null>(initial.nextCursor)
  const [unread, setUnread] = useState<number>(initial.unread)
  const [filter, setFilter] = useState<Filter>("all")
  const [status, setStatus] = useState<"ready" | "loading" | "error">("ready")
  const [loadingMore, setLoadingMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [announcement, setAnnouncement] = useState("")
  const [prefs, setPrefs] = useState<readonly NotificationPreference[]>(preferences)
  const [savingKind, setSavingKind] = useState<NotificationKind | null>(null)

  const visible = filter === "unread" ? rows.filter((row) => row.readAt === null) : rows
  const groups = groupByDay(visible, now)

  const load = useCallback(async (nextFilter: Filter): Promise<void> => {
    setStatus("loading")

    try {
      const result = await listNotificationsAction({
        limit: PAGE_SIZE,
        unreadOnly: nextFilter === "unread",
      })

      if (!result.ok) {
        setStatus("error")

        return
      }

      setRows(result.data.items)
      setCursor(result.data.nextCursor)
      setUnread(result.data.unread)
      setStatus("ready")
    } catch {
      setStatus("error")
    }
  }, [])

  function changeFilter(next: Filter): void {
    setFilter(next)
    setAnnouncement(next === "unread" ? "Showing unread notifications" : "Showing all notifications")
    void load(next)
  }

  async function loadMore(): Promise<void> {
    if (cursor === null || loadingMore) {
      return
    }

    setLoadingMore(true)

    try {
      const result = await listNotificationsAction({
        limit: PAGE_SIZE,
        cursor,
        unreadOnly: filter === "unread",
      })

      if (!result.ok) {
        setAnnouncement("Could not load more notifications. Try again.")

        return
      }

      setRows((previous) => [...previous, ...result.data.items])
      setCursor(result.data.nextCursor)
      setUnread(result.data.unread)
      setAnnouncement(
        result.data.items.length === 1 ? "1 more notification loaded" : `${result.data.items.length} more notifications loaded`,
      )
    } catch {
      setAnnouncement("Could not load more notifications. Try again.")
    } finally {
      setLoadingMore(false)
    }
  }

  async function markRead(ids: readonly string[] | null, all: boolean): Promise<void> {
    setBusy(true)

    try {
      const result = await markNotificationsReadAction(all ? { all: true } : { ids: [...(ids ?? [])] })

      if (!result.ok) {
        setAnnouncement("Could not mark that as read. Try again.")

        return
      }

      const marked = new Set(ids ?? [])
      const stamp = new Date().toISOString()

      setRows((previous) =>
        previous.map((row) =>
          all || marked.has(row.id) ? { ...row, readAt: row.readAt ?? stamp } : row,
        ),
      )
      setUnread(result.data.unread)
      setAnnouncement(all ? "All notifications marked as read" : "Marked as read")
    } catch {
      setAnnouncement("Could not mark that as read. Try again.")
    } finally {
      setBusy(false)
    }
  }

  async function savePreference(
    preference: NotificationPreference,
    change: { inApp?: boolean; email?: boolean },
  ): Promise<void> {
    const next = {
      inApp: change.inApp ?? preference.inApp,
      email: change.email ?? preference.email,
    }

    setSavingKind(preference.kind)

    try {
      const result = await saveNotificationPreferenceAction({
        kind: preference.kind,
        inApp: next.inApp,
        email: next.email,
      })

      if (!result.ok) {
        setAnnouncement(result.error)

        return
      }

      setPrefs((previous) =>
        previous.map((entry) =>
          entry.kind === preference.kind
            ? { ...entry, inApp: result.data.inApp, email: result.data.email }
            : entry,
        ),
      )
      setAnnouncement(`${preference.label} saved`)
    } catch {
      setAnnouncement("Could not save that. Try again.")
    } finally {
      setSavingKind(null)
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h2 text-foreground">Notifications</h1>
          <p className="mt-1 text-dense text-text-muted">
            {unread === 0
              ? "Nothing unread."
              : unread === 1
                ? "1 unread notification."
                : `${unread} unread notifications.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md bg-surface-muted p-1">
            {(["all", "unread"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => changeFilter(value)}
                className={cn(
                  "focus-ring inline-flex min-h-control-md min-w-control-md items-center justify-center rounded-sm px-3 text-small font-medium transition-colors duration-150",
                  filter === value
                    ? "bg-background text-foreground"
                    : "text-text-muted hover:text-foreground",
                )}
              >
                {value === "all" ? "All" : "Unread"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void markRead(null, true)}
            disabled={busy || unread === 0}
            className="focus-ring inline-flex min-h-control-md items-center rounded-md border border-border-control bg-background px-4 text-dense font-medium text-foreground hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
          >
            Mark all as read
          </button>
        </div>
      </div>

      <section aria-labelledby="notifications-list" className="rounded-card border border-border bg-background">
        <h2 id="notifications-list" className="sr-only">
          Your notifications
        </h2>

        {status === "loading" ? (
          <div aria-busy="true">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : null}

        {status === "error" ? (
          <div className="px-6 py-12 text-center">
            <p className="text-dense font-medium text-foreground">Could not load notifications</p>
            <p className="mt-1 text-small text-text-muted">Check your connection and try again.</p>
            <button
              type="button"
              onClick={() => void load(filter)}
              className="focus-ring mt-4 inline-flex min-h-control-md items-center rounded-md border border-border-control bg-background px-4 text-dense font-medium text-foreground hover:bg-surface-muted"
            >
              Try again
            </button>
          </div>
        ) : null}

        {status === "ready" && visible.length === 0 ? (
          <div className="mx-4 my-8 rounded-card bg-wash-gradient px-6 py-12 text-center">
            <p className="text-dense font-medium text-foreground">
              {filter === "unread" ? "Nothing unread" : "Nothing here yet"}
            </p>
            <p className="mt-1 text-small text-text-muted">
              {filter === "unread"
                ? "You have read everything. Switch to All to see what happened before."
                : "Sales, payouts and review decisions show up here as they happen."}
            </p>
          </div>
        ) : null}

        {status === "ready" && visible.length > 0 ? (
          <div>
            {groups.map((group) => (
              <div key={group.label}>
                <h3 className="border-b border-border bg-surface-subtle px-4 py-2 text-caption font-medium text-text-muted">
                  {group.label}
                </h3>
                <div>
                  {group.rows.map((row) => (
                    <div key={row.id} className="border-b border-border px-2 last:border-b-0">
                      <NotificationItem row={row} now={now} onActivate={(id) => void markRead([id], false)} />
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {cursor === null ? null : (
              <div className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  className="focus-ring inline-flex min-h-control-md items-center rounded-md border border-border-control bg-background px-4 text-dense font-medium text-foreground hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="notification-preferences" className="rounded-card border border-border bg-background">
        <div className="border-b border-border px-4 py-3">
          <h2 id="notification-preferences" className="text-h3 text-foreground">
            Preferences
          </h2>
          <p className="mt-1 text-small text-text-muted">
            Choose what reaches you in the app and by email. Notifications about money and security
            always arrive.
          </p>
        </div>

        {prefs.length === 0 ? (
          <p className="px-4 py-8 text-center text-small text-text-muted">
            Your account has no notification types yet.
          </p>
        ) : (
          <div>
            {NOTIFICATION_GROUPS.map((group) => {
              const entries = prefs.filter((entry) => entry.group === group)

              if (entries.length === 0) {
                return null
              }

              return (
                <div key={group}>
                  <h3 className="border-b border-border bg-surface-subtle px-4 py-2 text-caption font-medium text-text-muted">
                    {group}
                  </h3>
                  <ul>
                    {entries.map((entry) => (
                      <li
                        key={entry.kind}
                        className="flex flex-col gap-3 border-b border-border px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="text-dense font-medium text-foreground">{entry.label}</p>
                          <p className="mt-0.5 text-small text-text-muted">{entry.description}</p>
                          {entry.canDisable ? null : (
                            <p className="mt-1 text-caption text-text-subtle">
                              Always on. {entry.mandatoryReason ?? ""}
                            </p>
                          )}
                        </div>

                        {entry.canDisable ? (
                          <div className="flex items-center gap-6">
                            <label className="flex items-center gap-2 text-small text-text-muted">
                              <Switch
                                checked={entry.inApp}
                                disabled={savingKind === entry.kind}
                                onCheckedChange={(checked) =>
                                  void savePreference(entry, { inApp: checked })
                                }
                                aria-label={`In-app notifications for ${entry.label}`}
                              />
                              In-app
                            </label>
                            <label className="flex items-center gap-2 text-small text-text-muted">
                              <Switch
                                checked={entry.email}
                                disabled={savingKind === entry.kind}
                                onCheckedChange={(checked) =>
                                  void savePreference(entry, { email: checked })
                                }
                                aria-label={`Email notifications for ${entry.label}`}
                              />
                              Email
                            </label>
                          </div>
                        ) : (
                          <span className="text-small font-medium text-text-muted">Always on</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}
