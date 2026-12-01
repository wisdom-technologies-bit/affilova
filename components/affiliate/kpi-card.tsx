import { CountUp } from "@/components/charts/count-up"
import { Sparkline } from "@/components/charts/sparkline"
import type { IconComponent } from "@/components/ds/icons"
import type { MetricDefinition } from "@/lib/affiliate/definitions"
import { cn } from "@/lib/utils"

// One number on the overview: its name, its value, the mark that says which kind
// of number it is, and the shape of the days behind it.
//
// Two shapes, one description list:
//   * `FeatureKpi` is the dark card, on the feature gradient, spanning two
//     columns: the money the page is about, counted up once when the page
//     hydrates, in white, at display size, with the range stated in a flat chip.
//     There is never a second one.
//   * `KpiCard` is the white card. A tinted disc with a Phosphor mark, the label,
//     the value large and tabular, and the definition on the label as a title,
//     exactly as before, so nothing is only a hover away (the same sentence is in
//     the "How these are calculated" disclosure). Under the value, at the lower
//     right, a sparkline of the same days.
//
// The sparkline is decoration with a job and it is `aria-hidden`: the value is
// already text, and the card adds one visually hidden sentence naming the
// highest day, so a screen reader gets the shape's one fact without being read a
// path. Below three points no shape is drawn and the slot stays the same height.
//
// The disc's tint is the second signal after the word, never the first: five
// tints are in use across the row (green, blue, violet, amber, rose), each a
// measured pair from the design system, and each card still says what it is.
//
// Nothing here invents a number: the value is the string the caller measured, and
// the sparkline is the daily series that total was summed from.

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

/** A metric card's sparkline: the days behind the value, and the one fact about them. */
export interface KpiSparkline {
  /** The daily series for this metric, oldest day first. */
  values: readonly number[]
  /** The highest day, already formatted: "19 Nov 2026". */
  highest: string
}

export function KpiCard({
  metric,
  value,
  hint,
  icon: Icon,
  tint = "green",
  sparkline,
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
  /** The shape of the days behind the value, and the sentence that states it. */
  sparkline?: KpiSparkline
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

      <div className="mt-auto flex items-end justify-between gap-2 pt-3">
        <div className="min-w-0">
          <dd className="tabular text-h2 text-foreground">{value}</dd>
          {hint === undefined ? null : (
            <dd className="mt-0.5 text-small text-text-subtle">{hint}</dd>
          )}
        </div>
        {sparkline === undefined ? null : <Sparkline values={sparkline.values} />}
      </div>

      {sparkline === undefined ? null : (
        <dd className="sr-only">{`Highest on ${sparkline.highest}.`}</dd>
      )}
    </div>
  )
}

/**
 * The single most important money metric on the page, on the feature gradient.
 * One per page: a second one would leave the page with no focal point.
 */
export function FeatureKpi({
  metric,
  kobo,
  rangeLabel,
  className,
}: {
  metric: MetricDefinition
  /** The amount in kobo. It is counted up once, from the figure the server rendered. */
  kobo: number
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
      <dd className="mt-2 text-display text-feature-foreground">
        <CountUp kobo={kobo} />
      </dd>
      <dd className="mt-2 max-w-[44ch] text-small text-feature-foreground-muted">
        {metric.definition}
      </dd>
    </div>
  )
}
