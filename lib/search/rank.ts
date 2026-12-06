// Ranking, as a pure function.
//
// The palette ranks in three passes, and each one is decided here so it can be
// table-tested without a browser:
//
//   1. HOW WELL THE TEXT MATCHES. An exact match beats a prefix, a prefix beats
//      a word that starts inside the text, and any of those beats a fuzzy
//      subsequence match ("prds" finding "Products"). A query that matches
//      nothing is dropped, not ranked last.
//   2. HOW OFTEN AND HOW RECENTLY the person chose it. Frecency is
//      frequency times a recency decay: something opened ten times last week
//      outranks something opened once a year ago.
//   3. WHETHER IT BELONGS TO THE SECTION THEY ARE ALREADY IN. A "Products"
//      page is a better answer while you are on Products than while you are on
//      Analytics.
//
// Ties are broken by id, so the same query always gives the same order. Nothing
// here touches the network, the clock or storage: the caller passes the history
// and the current path.

/** One candidate, before it is ranked. */
export interface RankCandidate {
  /** Stable identity: "merchant:page:/products", "my_products:p-1". */
  id: string
  /** The words a person sees. */
  title: string
  /** Extra words that should match, already lower case. */
  keywords?: string
  /** The section it belongs to, matching the registry's section names. */
  section?: string
  /** Where it came from, so the caller can group it again. */
  group: string
  /** The order the source returned it in, used as the last tie-break. */
  sourceRank?: number
}

/** One entry in the local history: how often, and when last. */
export interface HistoryEntry {
  id: string
  count: number
  lastUsed: number
}

/** A candidate with its score, ready to render. */
export interface RankedItem<T extends RankCandidate> {
  item: T
  tier: MatchTier
  frecency: number
  boosted: boolean
}

/**
 * How well the text matched.
 *
 * 0 is an exact match, 1 a prefix, 2 a match inside the text, 3 a fuzzy
 * subsequence, and null is no match at all.
 */
export type MatchTier = 0 | 1 | 2 | 3

const TIER_EXACT: MatchTier = 0
const TIER_PREFIX: MatchTier = 1
const TIER_CONTAINS: MatchTier = 2
const TIER_FUZZY: MatchTier = 3

/** How long a use takes to lose half its weight, in days. */
const HALF_LIFE_DAYS = 14
const DAY_MS = 86_400_000

/**
 * The weight of one use, `age` days old: a half-life decay.
 *
 * A use today is worth 1, a use two weeks ago is worth a half, a use a month ago
 * is worth a quarter. That is enough to let a habit outrank a one-off without
 * making last year's habits permanent.
 */
export function decay(ageDays: number): number {
  if (!Number.isFinite(ageDays) || ageDays < 0) {
    return 1
  }

  return 0.5 ** (ageDays / HALF_LIFE_DAYS)
}

/** The score of one history entry at a moment. */
export function frecency(entry: HistoryEntry | undefined, now: number): number {
  if (entry === undefined || entry.count <= 0) {
    return 0
  }

  const ageDays = Math.max(0, (now - entry.lastUsed) / DAY_MS)

  return entry.count * decay(ageDays)
}

/**
 * Whether `query` appears in `text` as a subsequence: every character of the
 * query, in order, with anything in between. This is what makes "prds" find
 * "Products" and "wf" find "Withdrawals failed".
 */
export function isSubsequence(query: string, text: string): boolean {
  if (query === "") {
    return true
  }

  let cursor = 0

  for (const character of text) {
    if (character === query[cursor]) {
      cursor += 1

      if (cursor === query.length) {
        return true
      }
    }
  }

  return false
}

/**
 * The tier a candidate earns for a query, or null when it does not match.
 *
 * An empty query matches everything at the weakest tier, so the palette can show
 * "Recent" and "Pages" before anybody has typed.
 */
export function matchTier(candidate: RankCandidate, query: string): MatchTier | null {
  const needle = query.trim().toLowerCase()

  if (needle === "") {
    return TIER_CONTAINS
  }

  const title = candidate.title.toLowerCase()
  const keywords = (candidate.keywords ?? "").toLowerCase()
  const haystack = `${title} ${keywords}`

  if (title === needle) {
    return TIER_EXACT
  }

  if (title.startsWith(needle)) {
    return TIER_PREFIX
  }

  // A word boundary inside the title is as good as a prefix: "withdraw" should
  // find "Request withdrawal" before it finds anything fuzzy.
  if (title.includes(` ${needle}`) || keywords.split(/\s+/).some((word) => word.startsWith(needle))) {
    return TIER_PREFIX
  }

  if (haystack.includes(needle)) {
    return TIER_CONTAINS
  }

  // Fuzzy matching on a one or two character query would match everything, which
  // is noise rather than help.
  if (needle.length >= 3 && isSubsequence(needle, haystack)) {
    return TIER_FUZZY
  }

  return null
}

export interface RankOptions {
  query: string
  /** The moment "now", so the decay is testable. */
  now: number
  history?: ReadonlyMap<string, HistoryEntry>
  /** The section the person is currently in, if any. */
  currentSection?: string
  /** How many results to keep, or 0 for all of them. */
  limit?: number
}

/**
 * Rank the candidates and drop the ones that do not match.
 *
 * Order: tier, then boosted-because-you-are-here, then frecency, then the
 * source's own order, then id. Every step is deterministic, so two identical
 * calls give identical output.
 */
export function rankItems<T extends RankCandidate>(
  candidates: readonly T[],
  options: RankOptions,
): readonly RankedItem<T>[] {
  const ranked: RankedItem<T>[] = []

  for (const item of candidates) {
    const tier = matchTier(item, options.query)

    if (tier === null) {
      continue
    }

    ranked.push({
      item,
      tier,
      frecency: frecency(options.history?.get(item.id), options.now),
      boosted:
        options.currentSection !== undefined &&
        item.section !== undefined &&
        item.section === options.currentSection,
    })
  }

  ranked.sort((left, right) => {
    if (left.tier !== right.tier) {
      return left.tier - right.tier
    }

    if (left.boosted !== right.boosted) {
      return left.boosted ? -1 : 1
    }

    if (left.frecency !== right.frecency) {
      return right.frecency - left.frecency
    }

    const leftSource = left.item.sourceRank ?? Number.MAX_SAFE_INTEGER
    const rightSource = right.item.sourceRank ?? Number.MAX_SAFE_INTEGER

    if (leftSource !== rightSource) {
      return leftSource - rightSource
    }

    return left.item.id < right.item.id ? -1 : left.item.id > right.item.id ? 1 : 0
  })

  return options.limit !== undefined && options.limit > 0 ? ranked.slice(0, options.limit) : ranked
}
