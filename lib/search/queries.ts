import "server-only"

import { logger } from "@/lib/logger"
import { getSupabaseAdminClient } from "@/lib/supabase/admin"

import type {
  SearchGroup,
  SearchResponse,
  SearchResult,
  SearchSourceKey,
} from "./types"

// The federated search, on the server.
//
// One query fans out to every source the caller's roles can use, in parallel,
// each with a strict budget. A source that misses its budget is skipped and
// named in the answer, so the palette can say "Some results are missing" instead
// of pretending the search was complete.
//
// Three rules, and they are the whole design:
//
//   1. THE ACTOR DECIDES EVERYTHING. Each source calls a SQL function with the
//      caller's own id, and that function filters by the caller's own rows or
//      by a role they actually hold. The browser never sends an owner id, so
//      there is no id to get wrong.
//   2. NOTHING SENSITIVE COMES BACK. The SQL masks an address before it leaves
//      the database, and no row carries a token. The mapper below cannot add
//      one, because it only copies id, title and subtitle.
//   3. A SLOW SOURCE IS NOT A FAILED SEARCH. The budget is per source, so one
//      unhappy table cannot hold the palette for a second.

/** How long one source has, in milliseconds. */
export const SOURCE_BUDGET_MS = 250

/** How many rows one source may contribute. */
export const PER_SOURCE_LIMIT = 5

export interface SourceContext {
  actorId: string
  roles: readonly string[]
}

interface SourceDefinition {
  key: SearchSourceKey
  label: string
  /** Roles that may use it. An empty list means "any signed-in person". */
  roles: readonly string[]
  /** The SQL function, which is actor-scoped and returns up to `limit` rows. */
  fn: string
  /** How a row becomes a link. */
  href: (id: string, title: string) => string
}

const SOURCES: readonly SourceDefinition[] = [
  {
    key: "marketplace_products",
    label: "Marketplace",
    roles: ["affiliate"],
    fn: "search_marketplace_products",
    href: (_id, title) => `/marketplace?q=${encodeURIComponent(title)}`,
  },
  {
    key: "my_links",
    label: "My links",
    roles: ["affiliate"],
    fn: "search_my_links",
    href: () => "/my-links",
  },
  {
    key: "my_products",
    label: "My products",
    roles: ["vendor"],
    fn: "search_my_products",
    href: (id) => `/products/${id}`,
  },
  {
    key: "my_sales",
    label: "My sales",
    roles: ["vendor"],
    fn: "search_my_sales",
    href: () => "/sales",
  },
  {
    key: "my_affiliates",
    label: "My affiliates",
    roles: ["vendor"],
    fn: "search_my_affiliates",
    href: () => "/affiliates",
  },
  {
    key: "my_purchases",
    label: "My purchases",
    roles: [],
    fn: "search_my_purchases",
    href: (id) => `/receipts/${id}`,
  },
  {
    key: "admin_users",
    label: "People",
    roles: ["admin", "support"],
    fn: "search_admin_users",
    href: (id) => `/users/${id}`,
  },
  {
    key: "admin_orders",
    label: "Orders",
    roles: ["admin", "support", "finance"],
    fn: "search_admin_orders",
    href: (id) => `/transactions/orders/${id}`,
  },
  {
    key: "admin_withdrawals",
    label: "Withdrawals",
    roles: ["admin", "finance"],
    fn: "search_admin_withdrawals",
    href: () => "/withdrawals",
  },
  {
    key: "admin_products",
    label: "Products in review",
    roles: ["admin", "moderator"],
    fn: "search_admin_products",
    href: (id) => `/products/${id}`,
  },
  {
    key: "admin_disputes",
    label: "Disputes",
    roles: ["admin", "support", "finance"],
    fn: "search_admin_disputes",
    href: (id) => `/transactions/disputes/${id}`,
  },
]

/** The sources this person may use, in catalogue order. */
export function sourcesForRoles(roles: readonly string[]): readonly SourceDefinition[] {
  const held = new Set(roles)

  return SOURCES.filter((source) => source.roles.length === 0 || source.roles.some((role) => held.has(role)))
}

/** Every source key, for the tests and the palette's type. */
export const ALL_SOURCE_KEYS: readonly SearchSourceKey[] = SOURCES.map((source) => source.key)

const TIMEOUT = Symbol("timeout")

/**
 * Run one promise with a deadline.
 *
 * A promise that loses the race is left to settle on its own: the palette has
 * already moved on, and cancelling a database call mid-flight buys nothing.
 */
export async function withBudget<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined

  const deadline = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT), ms)
  })

  try {
    return await Promise.race([work, deadline])
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  }
}

/** One row from a SQL function, before it is mapped. */
function readRow(value: unknown): { id: string; title: string; subtitle: string } | null {
  if (typeof value !== "object" || value === null) {
    return null
  }

  const record = value as Record<string, unknown>
  const id = typeof record.id === "string" ? record.id : null
  const title = typeof record.title === "string" ? record.title.trim() : null
  const subtitle = typeof record.subtitle === "string" ? record.subtitle.trim() : ""

  if (id === null || id === "" || title === null || title === "") {
    return null
  }

  return { id, title, subtitle }
}

async function runSource(
  source: SourceDefinition,
  actorId: string,
  query: string,
): Promise<SearchResult[]> {
  const { data, error } = await getSupabaseAdminClient().rpc(source.fn, {
    p_actor: actorId,
    p_q: query,
    p_limit: PER_SOURCE_LIMIT,
  })

  if (error !== null) {
    throw new Error(`${source.fn}_failed`)
  }

  const rows = Array.isArray(data) ? data : []

  return rows
    .slice(0, PER_SOURCE_LIMIT)
    .map(readRow)
    .filter((row): row is { id: string; title: string; subtitle: string } => row !== null)
    .map((row) => ({
      id: `${source.key}:${row.id}`,
      source: source.key,
      title: row.title,
      subtitle: row.subtitle,
      href: source.href(row.id, row.title),
    }))
}

export interface RunOptions {
  /** The budget per source, for a test that wants a shorter one. */
  budgetMs?: number
}

/**
 * Ask every source at once and group what comes back.
 *
 * Groups keep the catalogue's order, so the palette's sections are stable from
 * one query to the next. A group with no rows is dropped.
 */
export async function runSources(
  context: SourceContext,
  query: string,
  options: RunOptions = {},
): Promise<SearchResponse> {
  const budget = options.budgetMs ?? SOURCE_BUDGET_MS
  const sources = sourcesForRoles(context.roles)

  const settled = await Promise.all(
    sources.map(async (source) => {
      try {
        const result = await withBudget(runSource(source, context.actorId, query), budget)

        return result === TIMEOUT ? { source, results: null } : { source, results: result }
      } catch {
        // A failing source is a skipped source, not a failed search. The kind is
        // logged without the query: what somebody searched for is theirs.
        logger.warn("search_source_failed", { source: source.key })

        return { source, results: null }
      }
    }),
  )

  const groups: SearchGroup[] = []
  const skipped: SearchSourceKey[] = []

  for (const entry of settled) {
    if (entry.results === null) {
      skipped.push(entry.source.key)

      continue
    }

    if (entry.results.length === 0) {
      continue
    }

    groups.push({
      source: entry.source.key,
      label: entry.source.label,
      results: entry.results,
    })
  }

  return { groups, skipped }
}
