import { describe, expect, it } from "vitest"

import {
  decay,
  frecency,
  isSubsequence,
  matchTier,
  rankItems,
  type HistoryEntry,
  type RankCandidate,
} from "./rank"

// Ranking, as a table.
//
// The palette's order is the whole feature: a person types three letters and the
// right row must be first. These are the rules from lib/search/rank.ts, each one
// stated as a case, so a change in the scorer that quietly reorders the palette
// fails here rather than in somebody's hands.

const NOW = Date.parse("2026-12-06T08:00:00.000Z")
const DAY = 86_400_000

function candidate(id: string, title: string, extra: Partial<RankCandidate> = {}): RankCandidate {
  return { id, title, group: "page", ...extra }
}

describe("matchTier", () => {
  it("ranks an exact title above a prefix, a prefix above a word inside, and all of them above a fuzzy match", () => {
    expect(matchTier(candidate("a", "Products"), "products")).toBe(0)
    expect(matchTier(candidate("b", "Products"), "prod")).toBe(1)
    expect(matchTier(candidate("c", "New products"), "prod")).toBe(1)
    expect(matchTier(candidate("d", "Reproduction"), "oduc")).toBe(2)
    expect(matchTier(candidate("e", "Payout details"), "pydt")).toBe(3)
  })

  it("is case insensitive, and ignores the whitespace around the query", () => {
    expect(matchTier(candidate("a", "Withdrawals"), "  WITHDRAW  ")).toBe(1)
  })

  it("matches the keywords as well as the title, so a page can be found by what it does", () => {
    expect(matchTier(candidate("a", "Payout details", { keywords: "bank account money" }), "bank")).toBe(1)
  })

  it("does not fuzzy match a query shorter than three characters", () => {
    // "pr" is inside "Products" anyway, so the case that matters is a two letter
    // query that is only a subsequence.
    expect(matchTier(candidate("a", "Payout details"), "pd")).toBeNull()
  })

  it("returns null when nothing matches", () => {
    expect(matchTier(candidate("a", "Products"), "zzzz")).toBeNull()
  })

  it("matches everything at the weakest tier when the query is empty", () => {
    expect(matchTier(candidate("a", "Products"), "")).toBe(2)
  })
})

describe("isSubsequence", () => {
  it("finds characters in order with anything in between", () => {
    expect(isSubsequence("prds", "products")).toBe(true)
    expect(isSubsequence("wf", "withdrawals failed")).toBe(true)
  })

  it("is false when the order is wrong or a character is missing", () => {
    expect(isSubsequence("sdrp", "products")).toBe(false)
    expect(isSubsequence("prodx", "products")).toBe(false)
  })

  it("is true for an empty query", () => {
    expect(isSubsequence("", "anything")).toBe(true)
  })
})

describe("decay and frecency", () => {
  it("halves a use every two weeks", () => {
    expect(decay(0)).toBe(1)
    expect(decay(14)).toBeCloseTo(0.5, 6)
    expect(decay(28)).toBeCloseTo(0.25, 6)
  })

  it("treats a clock that went backwards as today, not as a bonus", () => {
    expect(decay(-5)).toBe(1)
    expect(decay(Number.NaN)).toBe(1)
  })

  it("multiplies the count by the decay", () => {
    const entry: HistoryEntry = { id: "a", count: 4, lastUsed: NOW - 14 * DAY }

    expect(frecency(entry, NOW)).toBeCloseTo(2, 6)
  })

  it("is zero for an entry that is absent or unused", () => {
    expect(frecency(undefined, NOW)).toBe(0)
    expect(frecency({ id: "a", count: 0, lastUsed: NOW }, NOW)).toBe(0)
  })
})

describe("rankItems", () => {
  it("puts the better text match first, whatever the history says", () => {
    const items = [candidate("inside", "Reproduction kit"), candidate("prefix", "Products")]
    const history = new Map<string, HistoryEntry>([
      ["inside", { id: "inside", count: 50, lastUsed: NOW }],
    ])

    const ranked = rankItems(items, { query: "prod", now: NOW, history })

    expect(ranked.map((entry) => entry.item.id)).toEqual(["prefix", "inside"])
  })

  it("orders within a tier by frecency: often and recently wins", () => {
    const items = [candidate("rare", "Sales report"), candidate("habit", "Sales history")]
    const history = new Map<string, HistoryEntry>([
      ["rare", { id: "rare", count: 1, lastUsed: NOW }],
      ["habit", { id: "habit", count: 9, lastUsed: NOW - 2 * DAY }],
    ])

    const ranked = rankItems(items, { query: "sales", now: NOW, history })

    expect(ranked.map((entry) => entry.item.id)).toEqual(["habit", "rare"])
  })

  it("lets a stale habit lose to a fresh one", () => {
    const items = [candidate("old", "Sales report"), candidate("new", "Sales history")]
    const history = new Map<string, HistoryEntry>([
      ["old", { id: "old", count: 8, lastUsed: NOW - 120 * DAY }],
      ["new", { id: "new", count: 2, lastUsed: NOW }],
    ])

    const ranked = rankItems(items, { query: "sales", now: NOW, history })

    expect(ranked.map((entry) => entry.item.id)).toEqual(["new", "old"])
  })

  it("lifts the section you are already in above the rest of its tier", () => {
    const items = [
      candidate("other", "Products", { section: "merchant:sales" }),
      candidate("here", "Products", { section: "merchant:products" }),
    ]

    const ranked = rankItems(items, {
      query: "products",
      now: NOW,
      currentSection: "merchant:products",
    })

    expect(ranked.map((entry) => entry.item.id)).toEqual(["here", "other"])
    expect(ranked[0]?.boosted).toBe(true)
  })

  it("does not let the section boost beat a better text match", () => {
    const items = [
      candidate("here", "Reproduction kit", { section: "merchant:products" }),
      candidate("other", "Products", { section: "merchant:sales" }),
    ]

    const ranked = rankItems(items, {
      query: "prod",
      now: NOW,
      currentSection: "merchant:products",
    })

    expect(ranked.map((entry) => entry.item.id)).toEqual(["other", "here"])
  })

  it("breaks a remaining tie by the source order, then by id, so the order never wobbles", () => {
    const items = [
      candidate("b", "Sales"),
      candidate("a", "Sales"),
      candidate("first", "Sales", { sourceRank: 0 }),
      candidate("second", "Sales", { sourceRank: 1 }),
    ]

    const once = rankItems(items, { query: "sales", now: NOW })
    const twice = rankItems([...items].reverse(), { query: "sales", now: NOW })

    expect(once.map((entry) => entry.item.id)).toEqual(["first", "second", "a", "b"])
    expect(twice.map((entry) => entry.item.id)).toEqual(["first", "second", "a", "b"])
  })

  it("drops what does not match instead of ranking it last", () => {
    const items = [candidate("a", "Products"), candidate("b", "Withdrawals")]

    const ranked = rankItems(items, { query: "prod", now: NOW })

    expect(ranked.map((entry) => entry.item.id)).toEqual(["a"])
  })

  it("keeps everything, in the order it was given, for an empty query with no history", () => {
    const items = [candidate("a", "Overview"), candidate("b", "Products"), candidate("c", "Sales")]

    const ranked = rankItems(items, { query: "", now: NOW })

    expect(ranked.map((entry) => entry.item.id)).toEqual(["a", "b", "c"])
  })

  it("caps the list when a limit is given", () => {
    const items = Array.from({ length: 10 }, (_, index) => candidate(`p${index}`, `Product ${index}`))

    expect(rankItems(items, { query: "product", now: NOW, limit: 3 })).toHaveLength(3)
    expect(rankItems(items, { query: "product", now: NOW, limit: 0 })).toHaveLength(10)
  })
})
