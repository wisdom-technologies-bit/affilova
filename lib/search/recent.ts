"use client"

// The palette's memory of what a person actually uses.
//
// It lives in localStorage, per user and per host, and it never leaves the
// browser: the server never learns what anybody searches for. That is a privacy
// decision as much as a simplicity one, and it is why the search action audits
// nothing per keystroke.
//
// Three rules keep it honest:
//
//   * at most 50 entries. A use of something already there replaces it, so the
//     list is the person's habits and not a log.
//   * a use is one count and one timestamp, so frecency can weigh both.
//   * "Clear recent searches" empties it completely, and says so afterwards.

import type { HistoryEntry } from "./rank"

export const RECENT_LIMIT = 50

const PREFIX = "affilova.search.recent"

/** The storage key for one person on one host. */
export function recentKey(userId: string, app: string): string {
  return `${PREFIX}:${app}:${userId}`
}

function isEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== "object" || value === null) {
    return false
  }

  const record = value as Record<string, unknown>

  return (
    typeof record.id === "string" &&
    typeof record.count === "number" &&
    Number.isFinite(record.count) &&
    typeof record.lastUsed === "number" &&
    Number.isFinite(record.lastUsed)
  )
}

/**
 * Read the history, dropping anything that is not a well formed entry.
 *
 * A corrupt value is treated as an empty history rather than an error: the
 * palette must open even if somebody edited localStorage by hand.
 */
export function readRecent(storage: Pick<Storage, "getItem"> | null, key: string): HistoryEntry[] {
  if (storage === null) {
    return []
  }

  try {
    const raw = storage.getItem(key)

    if (raw === null) {
      return []
    }

    const parsed: unknown = JSON.parse(raw)

    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed.filter(isEntry).slice(0, RECENT_LIMIT)
  } catch {
    return []
  }
}

/** Write the history, newest first, capped. */
export function writeRecent(
  storage: Pick<Storage, "setItem"> | null,
  key: string,
  entries: readonly HistoryEntry[],
): void {
  if (storage === null) {
    return
  }

  try {
    storage.setItem(key, JSON.stringify(entries.slice(0, RECENT_LIMIT)))
  } catch {
    // A full or blocked store is not a reason for the palette to fail.
  }
}

/**
 * Record one use: bump the count, move it to the front, cap the list.
 *
 * A pure function of the old list and the use, so it is table-tested.
 */
export function recordUse(
  entries: readonly HistoryEntry[],
  id: string,
  now: number,
): HistoryEntry[] {
  const existing = entries.find((entry) => entry.id === id)
  const next: HistoryEntry = {
    id,
    count: (existing?.count ?? 0) + 1,
    lastUsed: now,
  }

  return [next, ...entries.filter((entry) => entry.id !== id)].slice(0, RECENT_LIMIT)
}

/** Drop one entry: used when a row no longer exists. */
export function forgetUse(entries: readonly HistoryEntry[], id: string): HistoryEntry[] {
  return entries.filter((entry) => entry.id !== id)
}

/** The entries as a map, which is what the ranker wants. */
export function toHistoryMap(entries: readonly HistoryEntry[]): Map<string, HistoryEntry> {
  return new Map(entries.map((entry) => [entry.id, entry]))
}

/** The browser's storage, or null where there is none (a test, a strict browser). */
export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}
