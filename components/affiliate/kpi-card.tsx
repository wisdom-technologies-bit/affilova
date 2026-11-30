import type { IconComponent } from "@/components/ds/icons"
import type { MetricDefinition } from "@/lib/affiliate/definitions"
import { cn } from "@/lib/utils"

// One number on the overview: its name, its value, and the icon that says which
// kind of number it is.
//
// Two shapes, one description list:
//   * `KpiCard` is the white card. A label top-left, a brand-50 disc with a
//     Phosphor mark top-right, the value large and tabular, and the definition on
//     the label as a title, exactly as before, so nothing is only a hover away
//     (the same sentence is in the "How these are calculated" disclosure).
//   * `FeatureKpi` is the one dark card on the page: the money the page is
//     about, in white on the feature surface, at display size. There is never a
//     second one.
//
// The values are the strings the caller measured. Nothing here formats, rounds or
// invents a number, and there is no trend arrow: the read actions do not return a
// comparison, so the cards do not imply one.

const CARD = "rounded-lg border border-border bg-background p-4"

export function KpiCard({
  metric,
  value,
  hint,
  icon: Icon,
  className,
}: {
  metric: MetricDefinition
  value: string
  /** One line under the value, where the screen has one to give. */
  hint?: string
  /** The 20px mark in the disc. Decorative: the label carries the meaning. */
  icon?: IconComponent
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
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600"
          >
            <Icon size="md" />
          </span>
        )}
      </div>
      <dd className="tabular mt-auto pt-2 text-h2 text-foreground">{value}</dd>
      {hint === undefined ? null : <dd className="mt-0.5 text-small text-text-subtle">{hint}</dd>}
    </div>
  )
}

/**
 * The single most important money metric on the page, on the dark feature
 * surface. One per page: a second one would leave the page with no focal point.
 */
export function FeatureKpi({
  metric,
  value,
  className,
}: {
  metric: MetricDefinition
  value: string
  className?: string
}) {
  return (
    <div className={cn("col-span-2 rounded-lg bg-feature p-5", className)}>
      <dt className="text-small font-medium text-feature-foreground">{metric.label}</dt>
      <dd className="tabular mt-1 text-display text-feature-foreground">{value}</dd>
      <dd className="mt-1 max-w-[44ch] text-small text-feature-foreground-muted">{metric.definition}</dd>
    </div>
  )
}
