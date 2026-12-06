"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { getNotificationSummaryAction } from "@/lib/notifications/actions"
import { pollDelay, shouldPoll } from "@/lib/notifications/polling"
import type { NotificationSummary } from "@/lib/notifications/read-types"

// The bell's freshness, without a new dependency.
//
// One cheap server call: a count and the three newest rows. It runs on mount,
// again whenever the tab becomes visible, and then on a timer that only ticks
// while the tab is visible and the browser is online. After a failure the timer
// slows down (lib/notifications/polling.ts owns the numbers), and one success
// brings it back to a minute.
//
// The rules live in that pure module so they are table-tested; this file is only
// the timer, the listeners and the state.

export type SummaryStatus = "loading" | "ready" | "error"

export interface SummaryState {
  status: SummaryStatus
  data: NotificationSummary
}

const EMPTY: NotificationSummary = { unread: 0, latest: [] }

export interface UseSummaryResult {
  state: SummaryState
  /** Fetch now: used when the panel opens. */
  refresh: () => Promise<void>
  /** Set the count locally after a mark-read, so the badge moves at once. */
  setUnread: (unread: number) => void
}

function isVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible"
}

function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false
}

export function useNotificationSummary(): UseSummaryResult {
  const [state, setState] = useState<SummaryState>({ status: "loading", data: EMPTY })
  const failures = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const schedule = useRef<() => void>(() => {})

  const load = useCallback(async (): Promise<void> => {
    try {
      const result = await getNotificationSummaryAction()

      if (result.ok) {
        failures.current = 0
        setState({ status: "ready", data: result.data })

        return
      }
    } catch {
      // A thrown action is the same as a failed one: the bell shows its error
      // state and the timer backs off.
    }

    failures.current += 1
    setState((previous) => ({ status: "error", data: previous.data }))
  }, [])

  schedule.current = () => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current)
      timer.current = undefined
    }

    if (!shouldPoll({ visible: isVisible(), online: isOnline() })) {
      return
    }

    timer.current = setTimeout(() => {
      void load().then(() => schedule.current())
    }, pollDelay(failures.current))
  }

  useEffect(() => {
    let cancelled = false

    const run = async (): Promise<void> => {
      await load()

      if (!cancelled) {
        schedule.current()
      }
    }

    void run()

    const onVisibility = (): void => {
      if (isVisible()) {
        void run()
      } else {
        // Hidden: stop the timer. The next visible event starts it again.
        schedule.current()
      }
    }

    const onNetwork = (): void => {
      void run()
    }

    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("online", onNetwork)
    window.addEventListener("offline", onNetwork)

    return () => {
      cancelled = true

      if (timer.current !== undefined) {
        clearTimeout(timer.current)
        timer.current = undefined
      }

      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("online", onNetwork)
      window.removeEventListener("offline", onNetwork)
    }
  }, [load])

  const refresh = useCallback(async (): Promise<void> => {
    await load()
  }, [load])

  const setUnread = useCallback((unread: number): void => {
    setState((previous) => ({
      status: previous.status,
      data: { unread: Math.max(0, unread), latest: previous.data.latest },
    }))
  }, [])

  return { state, refresh, setUnread }
}
