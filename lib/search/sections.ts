import { SHELL_NAVIGATION } from "@/components/app-shell/navigation"

import { rankItems, type HistoryEntry, type RankCandidate } from "./rank"
import { actionsForApp, pagesForApp } from "./registry"
import type { SearchApp, SearchGroup } from "./types"

// Turning what we have into the sections the palette draws.
//
// This is the join between three things that know nothing about each other: the
// registry (pages and actions), the server's groups of results, and the person's
// local history. It is a pure function of those and the current route, so the
// palette's order is testable without rendering anything.

export type CandidateKind = "page" | "action" | "result"

export interface PaletteCandidate extends RankCandidate {
  kind: CandidateKind
  title: string
  subtitle: string
  href: string | null
  iconKey: string
  hint: string
  section: string
  keywords: string
  intent: "copy_store_link" | "navigate"
  /** The RankCandidate field: which list it came from. */
  group: CandidateKind
}

export interface Section {
  key: string
  label: string
  items: readonly PaletteCandidate[]
}

/**
 * The section a path belongs to, in the registry's own naming.
 *
 * "/products/abc" is the products section; "/transactions?tab=disputes" is the
 * transactions section. The first segment is enough, and it matches how the
 * registry names sections, so a page and the route it is on agree.
 */
export function sectionForPath(app: SearchApp, pathname: string): string {
  const clean = pathname.replace(/^\/hosts\/[a-z]+/, "").split("?")[0] ?? ""
  const first = clean.split("/").filter((part) => part !== "")[0]

  return first === undefined ? `${app}:overview` : `${app}:${first}`
}

/** Every page and action this host offers, as candidates. */
export function localCandidates(app: SearchApp): readonly PaletteCandidate[] {
  const pages = pagesForApp(app).map<PaletteCandidate>((page) => ({
    id: page.id,
    kind: "page",
    title: page.label,
    subtitle: "",
    href: page.href,
    iconKey: page.icon,
    hint: "Page",
    section: page.section,
    keywords: page.keywords,
    intent: "navigate",
    group: "page",
  }))

  const actions = actionsForApp(app).map<PaletteCandidate>((action) => ({
    id: action.id,
    kind: "action",
    title: action.label,
    subtitle: "",
    href: action.href,
    iconKey: action.icon,
    hint: "Action",
    section: action.section,
    keywords: action.keywords,
    intent: action.intent,
    group: "action",
  }))

  return [...pages, ...actions]
}

/** The server's results, as candidates, keeping their order inside a group. */
export function resultCandidates(groups: readonly SearchGroup[]): readonly PaletteCandidate[] {
  return groups.flatMap((group) =>
    group.results.map<PaletteCandidate>((result, index) => ({
      id: result.id,
      kind: "result",
      title: result.title,
      subtitle: result.subtitle,
      href: result.href,
      iconKey: "magnifying-glass",
      hint: group.label,
      section: `result:${group.source}`,
      keywords: `${result.title} ${result.subtitle}`.toLowerCase(),
      intent: "navigate",
      group: "result",
      sourceRank: index,
    })),
  )
}

export interface BuildSectionsInput {
  app: SearchApp
  pathname: string
  query: string
  groups: readonly SearchGroup[]
  history: readonly HistoryEntry[]
  /** The moment the frecency decay is measured from. */
  now: number
}

/**
 * The sections, in the order the palette shows them.
 *
 * With an empty query the person gets their recent choices, then every page, then
 * every action: a menu of where they might be going. With a query they get the
 * same three lists ranked, then the server's groups in their own order.
 *
 * "Recent" only appears with an empty query. A recent row that no longer exists
 * (a deleted product) is dropped rather than shown as a dead link.
 */
export function buildSections(input: BuildSectionsInput): readonly Section[] {
  const local = localCandidates(input.app)
  const results = resultCandidates(input.groups)
  const byId = new Map([...local, ...results].map((item) => [item.id, item]))
  const historyMap = new Map(input.history.map((entry) => [entry.id, entry]))
  const currentSection = sectionForPath(input.app, input.pathname)
  const empty = input.query.trim() === ""

  const sections: Section[] = []

  if (empty && input.history.length > 0) {
    // No route boost here on purpose: "Recent" is what the person used, in the
    // order they used it. Lifting the page they happen to be on would turn the
    // list into a guess about where they are going.
    const recent = rankItems(
      input.history
        .map((entry) => byId.get(entry.id))
        .filter((item): item is PaletteCandidate => item !== undefined),
      { query: "", now: input.now, history: historyMap },
    )

    sections.push({
      key: "recent",
      label: "Recent",
      items: recent.map((entry) => entry.item),
    })
  }

  const pages = rankItems(
    local.filter((item) => item.kind === "page"),
    { query: input.query, now: input.now, history: historyMap, currentSection },
  )

  sections.push({ key: "pages", label: "Pages", items: pages.map((entry) => entry.item) })

  const actions = rankItems(
    local.filter((item) => item.kind === "action"),
    { query: input.query, now: input.now, history: historyMap, currentSection },
  )

  sections.push({ key: "actions", label: "Actions", items: actions.map((entry) => entry.item) })

  if (!empty) {
    for (const group of input.groups) {
      const items = results.filter((item) => item.section === `result:${group.source}`)

      // A group whose rows the query filtered out is not a section with nothing
      // in it: it is no section at all.
      if (items.length === 0) {
        continue
      }

      sections.push({ key: `result:${group.source}`, label: group.label, items })
    }
  }

  return sections
}

/** How many rows the palette is showing, for the live region. */
export function resultCount(sections: readonly Section[]): number {
  return sections
    .filter((section) => section.key.startsWith("result:"))
    .reduce((total, section) => total + section.items.length, 0)
}

/** The label announced after an answer: "5 results", "1 result", "No results". */
export function resultMessage(count: number, skipped: number): string {
  const base = count === 0 ? "No results" : count === 1 ? "1 result" : `${count} results`

  return skipped === 0 ? base : `${base}. Some sources did not answer in time.`
}

/** The sidebar label of a host, for the palette's placeholder. */
export function appLabel(app: SearchApp): string {
  return SHELL_NAVIGATION[app].label
}
