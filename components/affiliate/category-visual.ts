// What a product with no cover is drawn as, by category.
//
// A product without a cover used to be a grey block with a generic package mark,
// which said "something is missing here" on a grid where most cards are
// photographs. This module answers the same question the photograph would: what
// kind of thing is this. Each category gets one Phosphor icon and one of the
// design system's five chromatic tints, and the pair is fixed for the category so
// the same shelf always looks the same.
//
// Two rules hold the map together:
//
//   * The tint is chosen per category, not per card. Two products in Books are
//     the same green wherever they appear, so a person learns the shelf rather
//     than reading a colour. The pairing lives here and nowhere else.
//   * A category the map has not been taught still gets a stable answer. The
//     tint is derived from the category's own name, so a category a vendor adds
//     next month keeps the same tint on every render, in every session, on every
//     server. Nothing is random and nothing depends on the order of the grid.
//
// The tints are the five the design system already measures: green, amber, blue,
// violet and rose. Neutral is deliberately not one of them: it is the quiet row
// background, and a placeholder that reads as "no colour" is the grey block this
// replaces. It is the fallback tint only when a category arrives with no name at
// all, where there is nothing to derive from.
//
// The drawing is decorative. The card's title is the thing with meaning, the
// category name is already a chip on a covered card, and the placeholder is
// aria-hidden, so a screen reader hears the product once rather than twice.

import {
  BookOpen,
  ChartLine,
  Eye,
  GearSix,
  Heart,
  Medal,
  Megaphone,
  Package,
  SquaresFour,
  Storefront,
  type IconComponent,
} from "@/components/ds/icons"

/** The five chromatic tints a category may be drawn on. */
export const CATEGORY_TINTS = ["green", "amber", "blue", "violet", "rose"] as const

export type CategoryTint = (typeof CATEGORY_TINTS)[number] | "neutral"

export interface CategoryVisual {
  /** The mark inside the disc. */
  icon: IconComponent
  /** The panel's tint pair. */
  tint: CategoryTint
}

/**
 * The nine categories the catalogue seeds, in the order they are sorted.
 *
 * The slugs are the `product_categories` slugs: the database is the list, and
 * `visual-pass-5.test.ts` reads the seed and fails if one of them is
 * missing here, so adding a category to the catalogue cannot quietly leave a card
 * on the fallback mark.
 */
export const CATEGORY_VISUALS: Readonly<Record<string, CategoryVisual>> = {
  education: { icon: Medal, tint: "blue" },
  software: { icon: GearSix, tint: "violet" },
  ebooks: { icon: BookOpen, tint: "amber" },
  video: { icon: Eye, tint: "rose" },
  audio: { icon: Megaphone, tint: "green" },
  graphics: { icon: SquaresFour, tint: "rose" },
  business: { icon: Storefront, tint: "blue" },
  health: { icon: Heart, tint: "green" },
  finance: { icon: ChartLine, tint: "amber" },
}

/** What an unknown category, or a category with no name, is drawn as. */
export const FALLBACK_VISUAL: CategoryVisual = { icon: Package, tint: "neutral" }

/**
 * A stable index into CATEGORY_TINTS for a name.
 *
 * A tiny polynomial hash, not a random one: the same name gives the same index in
 * every process, on every machine, in every render. It is used only to pick a
 * tint, so collisions are harmless: two untaught categories may share a colour,
 * and neither of them is a colour anyone was promised.
 */
export function tintIndexFor(name: string): number {
  let hash = 0

  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) % 100_000
  }

  return hash % CATEGORY_TINTS.length
}

/**
 * The mark and the tint for a category.
 *
 * The slug is what the map is keyed by, because a slug is the stored value and
 * a name is editable copy. A category the map does not know is drawn on the
 * generic mark and given a tint from its name, so it still has a colour of its
 * own rather than the neutral block.
 */
export function categoryVisual(slug: string, name: string): CategoryVisual {
  const known = CATEGORY_VISUALS[slug.trim().toLowerCase()]

  if (known !== undefined) {
    return known
  }

  if (name.trim() === "") {
    return FALLBACK_VISUAL
  }

  return { icon: FALLBACK_VISUAL.icon, tint: CATEGORY_TINTS[tintIndexFor(name)] }
}

/** The tint's surface and foreground classes, written out so Tailwind sees them. */
const TINT_CLASSES: Readonly<Record<CategoryTint, { panel: string; mark: string }>> = {
  green: { panel: "bg-tint-green-bg", mark: "text-tint-green-fg" },
  amber: { panel: "bg-tint-amber-bg", mark: "text-tint-amber-fg" },
  blue: { panel: "bg-tint-blue-bg", mark: "text-tint-blue-fg" },
  violet: { panel: "bg-tint-violet-bg", mark: "text-tint-violet-fg" },
  rose: { panel: "bg-tint-rose-bg", mark: "text-tint-rose-fg" },
  neutral: { panel: "bg-tint-neutral-bg", mark: "text-tint-neutral-fg" },
}

export function categoryTintClasses(tint: CategoryTint): { panel: string; mark: string } {
  return TINT_CLASSES[tint]
}
