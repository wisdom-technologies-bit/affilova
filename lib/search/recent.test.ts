import { describe, expect, it } from "vitest"

import {
  RECENT_LIMIT,
  forgetUse,
  readRecent,
  recentKey,
  recordUse,
  toHistoryMap,
  writeRecent,
} from "./recent"

// The palette's memory of what a person uses.
//
// It is localStorage, so these tests use a small in-memory stand-in with the two
// methods the module actually calls. The point of each case is that a corrupt or
// hostile value cannot break the palette, and that the list stays a list of
// habits rather than a log.

function fakeStorage(initial: Record<string, string> = {}): {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  dump: () => Record<string, string>
} {
  const data: Record<string, string> = { ...initial }

  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value
    },
    dump: () => data,
  }
}

const NOW = Date.parse("2026-12-06T08:00:00.000Z")

describe("recentKey", () => {
  it("keeps one list per person per host, so two accounts on one browser never mix", () => {
    expect(recentKey("user-1", "merchant")).not.toBe(recentKey("user-2", "merchant"))
    expect(recentKey("user-1", "merchant")).not.toBe(recentKey("user-1", "admin"))
  })
})

describe("readRecent", () => {
  it("reads what writeRecent wrote", () => {
    const storage = fakeStorage()
    const key = recentKey("u", "merchant")

    writeRecent(storage, key, [{ id: "a", count: 2, lastUsed: NOW }])

    expect(readRecent(storage, key)).toEqual([{ id: "a", count: 2, lastUsed: NOW }])
  })

  it("is empty when nothing was stored, or when there is no storage at all", () => {
    expect(readRecent(fakeStorage(), "k")).toEqual([])
    expect(readRecent(null, "k")).toEqual([])
  })

  it("treats corrupt JSON as an empty list rather than throwing", () => {
    expect(readRecent(fakeStorage({ k: "{not json" }), "k")).toEqual([])
    expect(readRecent(fakeStorage({ k: '{"id":"a"}' }), "k")).toEqual([])
  })

  it("drops entries that are not well formed and keeps the rest", () => {
    const raw = JSON.stringify([
      { id: "good", count: 1, lastUsed: NOW },
      { id: "no-count" },
      { id: 7, count: 1, lastUsed: NOW },
      { id: "nan", count: Number.NaN, lastUsed: NOW },
      null,
    ])

    expect(readRecent(fakeStorage({ k: raw }), "k")).toEqual([{ id: "good", count: 1, lastUsed: NOW }])
  })

  it("never returns more than the cap, even if the stored value has more", () => {
    const raw = JSON.stringify(
      Array.from({ length: RECENT_LIMIT + 20 }, (_, index) => ({
        id: `p${index}`,
        count: 1,
        lastUsed: NOW,
      })),
    )

    expect(readRecent(fakeStorage({ k: raw }), "k")).toHaveLength(RECENT_LIMIT)
  })
})

describe("recordUse", () => {
  it("puts a new entry at the front with a count of one", () => {
    expect(recordUse([], "a", NOW)).toEqual([{ id: "a", count: 1, lastUsed: NOW }])
  })

  it("bumps an existing entry and moves it to the front instead of duplicating it", () => {
    const entries = [
      { id: "a", count: 1, lastUsed: NOW - 1_000 },
      { id: "b", count: 3, lastUsed: NOW - 500 },
    ]

    expect(recordUse(entries, "a", NOW)).toEqual([
      { id: "a", count: 2, lastUsed: NOW },
      { id: "b", count: 3, lastUsed: NOW - 500 },
    ])
  })

  it("caps the list, dropping the oldest use", () => {
    const entries = Array.from({ length: RECENT_LIMIT }, (_, index) => ({
      id: `p${index}`,
      count: 1,
      lastUsed: NOW,
    }))

    const next = recordUse(entries, "new", NOW)

    expect(next).toHaveLength(RECENT_LIMIT)
    expect(next[0]?.id).toBe("new")
    expect(next.some((entry) => entry.id === `p${RECENT_LIMIT - 1}`)).toBe(false)
  })
})

describe("forgetUse", () => {
  it("removes one entry and leaves the others in order", () => {
    const entries = [
      { id: "a", count: 1, lastUsed: NOW },
      { id: "b", count: 1, lastUsed: NOW },
    ]

    expect(forgetUse(entries, "a")).toEqual([{ id: "b", count: 1, lastUsed: NOW }])
    expect(forgetUse(entries, "zzz")).toHaveLength(2)
  })
})

describe("writeRecent", () => {
  it("stores at most the cap", () => {
    const storage = fakeStorage()
    const many = Array.from({ length: RECENT_LIMIT + 5 }, (_, index) => ({
      id: `p${index}`,
      count: 1,
      lastUsed: NOW,
    }))

    writeRecent(storage, "k", many)

    expect(JSON.parse(storage.dump().k ?? "[]")).toHaveLength(RECENT_LIMIT)
  })

  it("swallows a full or blocked store: the palette must still open", () => {
    const blocked = {
      setItem: () => {
        throw new Error("QuotaExceededError")
      },
    }

    expect(() => writeRecent(blocked, "k", [])).not.toThrow()
    expect(() => writeRecent(null, "k", [])).not.toThrow()
  })

  it("clears the list when given an empty one", () => {
    const storage = fakeStorage()
    writeRecent(storage, "k", [{ id: "a", count: 1, lastUsed: NOW }])
    writeRecent(storage, "k", [])

    expect(readRecent(storage, "k")).toEqual([])
  })
})

describe("toHistoryMap", () => {
  it("keys the entries by id, which is what the ranker asks for", () => {
    const map = toHistoryMap([
      { id: "a", count: 1, lastUsed: NOW },
      { id: "b", count: 2, lastUsed: NOW },
    ])

    expect(map.get("b")?.count).toBe(2)
    expect(map.get("missing")).toBeUndefined()
  })
})
