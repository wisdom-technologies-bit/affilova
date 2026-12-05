import type { ReactNode } from "react"

import { DataTable as DsDataTable } from "@/components/ds/data-table"

// One table, two shapes: a real table on a wide screen and one card per row on a
// narrow one. The same columns feed both, so a fact cannot be missing from the
// phone.
//
// This is the affiliate screens' name for the design system's DataTable, kept so
// every existing call site still compiles. The rules the table keeps live in
// components/ds/data-table: a caption for screen readers, real column headers
// with scope, a row header in the first column, right-aligned tabular numbers, a
// sticky header, and loading, empty and error as states of the same table.
//
// The affiliate pass adds two things and changes no rule: the header row sits on
// the muted surface rather than the subtle one, so it reads as a band above the
// rows on a white card, and the card itself takes the large radius the rest of
// the dashboard uses.

export interface Column<T> {
  key: string
  header: string
  render: (row: T) => ReactNode
  align?: "start" | "end"
  /** false hides the column in the mobile card (a redundant badge, say). */
  card?: boolean
  /** A shorter heading for the phone card, when the full one wraps. */
  cardLabel?: string
}

const TABLE_SKIN = "[&_thead_th]:bg-surface-muted"

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  emptyMessage,
  emptyHint,
  scrollX = false,
}: {
  caption: string
  columns: readonly Column<T>[]
  rows: readonly T[]
  rowKey: (row: T) => string
  emptyMessage: string
  /** A sentence under the empty title, so an empty table is not a bare box. */
  emptyHint?: string
  /** Scroll sideways rather than push the page, for a table with many columns. */
  scrollX?: boolean
}) {
  return (
    <DsDataTable
      caption={caption}
      columns={columns}
      rows={rows}
      rowKey={rowKey}
      empty={emptyHint === undefined ? { title: emptyMessage } : { title: emptyMessage, description: emptyHint }}
      className={TABLE_SKIN}
      scrollX={scrollX}
    />
  )
}
