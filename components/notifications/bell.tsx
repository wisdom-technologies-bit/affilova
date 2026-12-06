"use client"

import { useCallback, useRef, useState } from "react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { returnFocusTo } from "@/lib/a11y/focus-return"
import {
  listNotificationsAction,
  markNotificationsReadAction,
} from "@/lib/notifications/actions"
import type { NotificationRow } from "@/lib/notifications/read-types"

import { BellTrigger } from "./bell-trigger"
import { NotificationPanel, type PanelStatus, type PanelTab } from "./notification-panel"
import { useNotificationSummary } from "./use-summary"

// The bell in the topbar.
//
// A 44px ghost button with the Phosphor bell and a badge, on every width. The
// badge is a number, capped at 99+, and the button's accessible name says the
// same thing in words ("Notifications, 3 unread"): the count is never carried by
// a coloured dot alone.
//
// The panel is a Radix Popover, so the dialog semantics, the Escape key and the
// focus trap are the ones the rest of the product already uses. What is added
// here:
//
//   * the list is fetched when the panel opens, not before, so a person who never
//     opens the bell costs one cheap summary call a minute and nothing else;
//   * a row marks itself read when it is opened, and the badge moves from the
//     answer without a reload;
//   * focus goes back to the bell when the panel closes, through
//     lib/a11y/focus-return.ts, which is the product's one rule for that;
//   * a new arrival is announced politely, once, in a live region.

const LIST_LIMIT = 12

export function NotificationBell({ className }: { className?: string }) {
  const { state, refresh, setUnread } = useNotificationSummary()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<PanelTab>("all")
  const [rows, setRows] = useState<readonly NotificationRow[]>([])
  const [status, setStatus] = useState<PanelStatus>("loading")
  const [busy, setBusy] = useState(false)
  const [announcement, setAnnouncement] = useState("")
  const [now, setNow] = useState(() => new Date())

  const triggerRef = useRef<HTMLButtonElement>(null)
  const seenUnread = useRef<number>(0)

  const unread = state.data.unread

  const loadList = useCallback(async (): Promise<void> => {
    setStatus("loading")

    try {
      const result = await listNotificationsAction({ limit: LIST_LIMIT })

      if (!result.ok) {
        setStatus("error")

        return
      }

      setRows(result.data.items)
      setUnread(result.data.unread)
      setStatus("ready")

      const arrived = result.data.unread - seenUnread.current

      if (seenUnread.current > 0 && arrived > 0) {
        setAnnouncement(arrived === 1 ? "1 new notification" : `${arrived} new notifications`)
      }

      seenUnread.current = result.data.unread
    } catch {
      setStatus("error")
    }
  }, [setUnread])

  function handleOpenChange(next: boolean): void {
    setOpen(next)

    if (!next) {
      return
    }

    setTab("all")
    setNow(new Date())
    setAnnouncement("")
    void loadList()
    void refresh()
  }

  async function markRead(ids: readonly string[] | null, all: boolean): Promise<void> {
    setBusy(true)

    try {
      const result = await markNotificationsReadAction(all ? { all: true } : { ids: [...(ids ?? [])] })

      if (!result.ok) {
        setAnnouncement("Could not mark that as read. Try again.")

        return
      }

      setUnread(result.data.unread)
      seenUnread.current = result.data.unread

      const marked = new Set(ids ?? [])

      setRows((previous) =>
        previous.map((row) =>
          all || marked.has(row.id)
            ? { ...row, readAt: row.readAt ?? new Date().toISOString() }
            : row,
        ),
      )

      setAnnouncement(all ? "All notifications marked as read" : "Marked as read")
    } catch {
      setAnnouncement("Could not mark that as read. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <BellTrigger ref={triggerRef} unread={unread} className={className} />
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        aria-label="Notifications"
        className="w-[380px] max-w-[calc(100vw-1rem)] p-0 max-sm:w-[calc(100vw-1rem)]"
        // Radix would return focus to its trigger on its own. This product has
        // one rule for that, and it is in lib/a11y/focus-return.ts: the opener,
        // or the main landmark when the opener has gone.
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusTo(triggerRef.current, document)
        }}
        onEscapeKeyDown={() => {
          setOpen(false)
        }}
      >
        <NotificationPanel
          status={status}
          rows={rows}
          tab={tab}
          onTabChange={setTab}
          onMarkAll={() => void markRead(null, true)}
          onMarkRead={(id) => void markRead([id], false)}
          onRetry={() => void loadList()}
          now={now}
          announcement={announcement}
          busy={busy}
        />
      </PopoverContent>
    </Popover>
  )
}
