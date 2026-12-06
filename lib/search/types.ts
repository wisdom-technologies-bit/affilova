// The shapes the palette and the server agree on.
//
// Everything here is a plain object of strings and numbers, because it crosses
// from a server action to a client component. Icons are string keys resolved on
// the client; nothing here is a function or a component.

import type { ShellApp } from "@/components/app-shell/navigation"

/** The four hosts the palette runs on. */
export type SearchApp = ShellApp

/**
 * One source of results.
 *
 * A source is a thing a person can look through: their products, their links,
 * the orders they sold. Each one is permission-trimmed on the server, so the
 * client never decides what a person may see.
 */
export type SearchSourceKey =
  | "marketplace_products"
  | "my_links"
  | "my_products"
  | "my_sales"
  | "my_affiliates"
  | "my_purchases"
  | "admin_users"
  | "admin_orders"
  | "admin_withdrawals"
  | "admin_products"
  | "admin_disputes"

/** One row in the palette. */
export interface SearchResult {
  /** Unique within the response: "<source>:<id>". */
  id: string
  source: SearchSourceKey
  title: string
  /** A second line: a vendor, a status, a masked address. Never a token. */
  subtitle: string
  /** Where the row goes. Always a relative path. */
  href: string
}

/** One heading in the palette, with its rows. */
export interface SearchGroup {
  source: SearchSourceKey
  label: string
  results: readonly SearchResult[]
}

/** What the palette's search action answers. */
export interface SearchResponse {
  groups: readonly SearchGroup[]
  /** The sources that did not answer inside their budget. */
  skipped: readonly SearchSourceKey[]
}

/** A page in the palette's navigation section. */
export interface SearchPage {
  id: string
  label: string
  href: string
  /** Words that should also match this page, lower case. */
  keywords: string
  /** The section it belongs to, for the current-route boost. */
  section: string
  icon: string
}

/** An action in the palette. Only real ones, that exist today. */
export interface SearchAction {
  id: string
  label: string
  /** Where it goes, or null when it runs on the palette itself. */
  href: string | null
  keywords: string
  section: string
  icon: string
  /** What happens when it is chosen, when it is not a plain link. */
  intent: "copy_store_link" | "navigate"
}
