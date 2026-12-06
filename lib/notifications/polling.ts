// When the bell asks again.
//
// The rule the brief sets: fetch on mount, fetch when the tab becomes visible,
// then poll once a minute ONLY while the tab is visible and the browser is
// online, and back off after errors. No new dependency, no websocket, no service
// worker: a summary call is one cheap read, and a minute is often enough for a
// badge.
//
// Everything here is a pure decision so it can be table-tested without a timer,
// a browser or a network. The hook in components/notifications/use-summary.ts
// only does what these functions say.

/** The normal cadence: once a minute, while somebody is looking. */
export const POLL_INTERVAL_MS = 60_000

/** The longest wait after a run of failures. Five minutes is still "soon". */
export const MAX_BACKOFF_MS = 5 * 60_000

/**
 * Whether the bell should be polling at all.
 *
 * A hidden tab is a tab nobody is reading: polling it spends a request a minute
 * on a badge that is not on screen. Coming back to the tab fetches immediately,
 * so the count is never stale for longer than the switch back.
 */
export function shouldPoll(state: { visible: boolean; online: boolean }): boolean {
  return state.visible && state.online
}

/**
 * How long to wait before the next attempt.
 *
 * No failures: a minute. One failure: two. Two: four. Three or more: five,
 * the cap. A success resets the count, so a blip costs one slower poll and not a
 * permanently lazy bell.
 */
export function pollDelay(consecutiveFailures: number): number {
  if (!Number.isFinite(consecutiveFailures) || consecutiveFailures <= 0) {
    return POLL_INTERVAL_MS
  }

  const doublings = Math.min(Math.floor(consecutiveFailures), 3)
  const delay = POLL_INTERVAL_MS * 2 ** doublings

  return Math.min(delay, MAX_BACKOFF_MS)
}
