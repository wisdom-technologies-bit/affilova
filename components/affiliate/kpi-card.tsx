import type { IconComponent } from "@/components/ds/icons"
import type { MetricDefinition } from "@/lib/affiliate/definitions"
import { cn } from "@/lib/utils"

// One number on the overview: its name, its value, and the icon that says which
// kind of number it is.
//
// Two shapes, one description list:
//   * `FeatureKpi` is the dark card, on the feature gradient, spanning two
//     columns: the money the page is about, in white, at display size, with the
//     range stated in a flat chip. There is never a second one.
//   * `KpiCard` is the white card. A tinted disc with a Phosphor mark, the label,
//     the value large and tabular, and the definition on the label as a title,
//     exactly as before, so nothing is only a hover away (the same sentence is in
//     the "How these are calculated" disclosure).
//
// The disc's tint is the second signal after the word, never the first: five
// tints are in use across the row (green, blue, violet, amber, rose), each a
// measured pair from the design system, and each card still says what it is.
//
// The values are the strings the caller measured. Nothing here formats, rounds or
// invents a number, and there is no trend arrow: the read actions do not return a
// comparison, so the cards do not imply one.

const CARD =
  "rounded-2xl border border-border bg-background p-4 shadow-card transition-shadow duration-150"

/** The five tint discs, as literal classes so Tailwind emits them. */
export const KPI_TINTS = {
  green: "bg-tint-green-bg text-tint-green-fg",
  blue: "bg-tint-blue-bg text-tint-blue-fg",
  violet: "bg-tint-violet-bg text-tint-violet-fg",
  amber: "bg-tint-amber-bg text-tint-amber-fg",
  rose: "bg-tint-rose-bg text-tint-rose-fg",
} as const

export type KpiTint = keyof typeof KPI_TINTS

export function KpiCard({
  metric,
  value,
  hint,
  icon: Icon,
  tint = "green",
  className,
}: {
  metric: MetricDefinition
  value: string
  /** One line under the value, where the screen has one to give. */
  hint?: string
  /** The 20px mark in the disc. Decorative: the label carries the meaning. */
  icon?: IconComponent
  /** The disc's tint. A second signal, never the only one. */
  tint?: KpiTint
  className?: string
}) {
  return (
    <div className={cn(CARD, "flex flex-col", className)}>
      <div className="flex items-start justify-between gap-3">
        <dt className="text-small font-medium text-text-muted" title={metric.definition}>
          {metric.label}
        </dt>
        {Icon === undefined ? null : (
          <span
            aria-hidden="true"
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
              KPI_TINTS[tint],
            )}
          >
            <Icon size="md" />
          </span>
        )}
      </div>
      <dd className="tabular mt-auto pt-3 text-h2 text-foreground">{value}</dd>
      {hint === undefined ? null : <dd className="mt-0.5 text-small text-text-subtle">{hint}</dd>}
    </div>
  )
}

/**
 * The single most important money metric on the page, on the feature gradient.
 * One per page: a second one would leave the page with no focal point.
 */
export function FeatureKpi({
  metric,
  value,
  rangeLabel,
  className,
}: {
  metric: MetricDefinition
  value: string
  /** The days the number covers, as words: "14 Nov 2026 to 20 Nov 2026". */
  rangeLabel: string
  className?: string
}) {
  return (
    <div className={cn("col-span-2 rounded-2xl bg-feature-gradient p-5 shadow-card", className)}>
      <div className="flex items-start justify-between gap-3">
        <dt className="text-small font-medium text-feature-foreground">{metric.label}</dt>
        {/* A flat chip: one colour, one alpha, no gradient of its own. */}
        <span className="shrink-0 rounded-full bg-feature-foreground/15 px-2.5 py-1 text-caption text-feature-foreground">
          {rangeLabel}
        </span>
      </div>
      <dd className="tabular mt-2 text-display text-feature-foreground">{value}</dd>
      <dd className="mt-2 max-w-[44ch] text-small text-feature-foreground-muted">
        {metric.definition}
      </dd>
    </div>
  )
}
