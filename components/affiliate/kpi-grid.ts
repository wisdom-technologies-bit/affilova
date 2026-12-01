// How the KPI cards fill their grid, at every width, with no empty cell.
//
// The overview has one feature card, which spans two columns and is drawn first,
// and six small cards after it: eight cells, and in a four-column grid that is
// exactly two full rows. Any other count is possible (a page that grows a card, or
// a fixture that renders eight), so the span of the last card is computed rather
// than written down: whatever is left over in the final row is absorbed by the
// last card, which then fills it.
//
// The classes are literal strings because Tailwind only emits a class it can see
// in the source. A computed `col-span-${n}` would be a class that exists in the
// markup and not in the stylesheet, which is the quietest kind of layout bug.
//
// The grid itself is two columns below lg and four at lg and up, so a card has a
// span for each.

/** The span a card takes at the two-column width and at the four-column width. */
export interface Span {
  base: number
  lg: number
}

const BASE_SPAN: Readonly<Record<number, string>> = {
  1: "",
  2: "col-span-2",
}

const LG_SPAN: Readonly<Record<number, string>> = {
  1: "",
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
}

const XL_SPAN: Readonly<Record<number, string>> = {
  1: "",
  2: "xl:col-span-2",
  3: "xl:col-span-3",
  4: "xl:col-span-4",
}

/** How many columns the grid has at each width. */
export const KPI_COLUMNS = { base: 2, lg: 4 } as const

/**
 * The merchant overview's grid: two columns on a tablet, four from 1280 up.
 *
 * It is a second entry rather than a change to KPI_COLUMNS because the affiliate
 * dashboard's four columns start at 1024 and the merchant's at 1280, and a grid
 * that moved under the affiliate page would be a change nobody asked for. The
 * arithmetic is the same function, so neither can develop a hole.
 */
export const KPI_COLUMNS_XL = { base: 2, xl: 4 } as const

/**
 * The span of each small card, given how many there are.
 *
 * The feature card is not in this list: it is always first and always takes
 * `featureSpan` cells. It is counted here only so the rows add up.
 */
export function spansFor(cardCount: number, columns: number, featureSpan = 2): Span[] {
  if (cardCount <= 0) {
    return []
  }

  const cells = cardCount + Math.min(featureSpan, columns)
  const remainder = cells % columns
  const lastSpan = remainder === 0 ? 1 : 1 + (columns - remainder)

  return Array.from({ length: cardCount }, (_, index) => {
    const last = index === cardCount - 1

    return {
      base: last ? Math.min(lastSpan, KPI_COLUMNS.base) : 1,
      lg: last ? Math.min(lastSpan, KPI_COLUMNS.lg) : 1,
    }
  })
}

/** The Tailwind classes for one span, at both widths. */
export function spanClass(span: Span): string {
  return [BASE_SPAN[span.base] ?? "", LG_SPAN[span.lg] ?? ""].filter((name) => name !== "").join(" ")
}

/** The same, for a grid whose wide width starts at 1280 rather than 1024. */
export function spanClassXl(span: Span): string {
  return [BASE_SPAN[span.base] ?? "", XL_SPAN[span.lg] ?? ""].filter((name) => name !== "").join(" ")
}

/**
 * The cells the spans fill at one width, including the feature card's own.
 *
 * A caller uses this to prove the last row is full: `spannedCells % columns` has
 * to be zero, or the grid has a hole that reads as a card that failed to load.
 */
export function spannedCells(spans: readonly Span[], columns: number, featureSpan = 2): number {
  const cards = spans.reduce(
    (sum, span) => sum + (columns === KPI_COLUMNS.base ? span.base : span.lg),
    0,
  )

  return cards + Math.min(featureSpan, columns)
}
