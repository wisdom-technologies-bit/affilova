import { formatCount } from "@/lib/affiliate/definitions"
import { cn } from "@/lib/utils"

import { funnelSteps, type FunnelInput } from "./derive"

// A funnel: three or four named counts, each bar a share of the first.
//
// The bars share one scale, which is the first step's count. That is the whole
// point of a funnel: if each bar were scaled to itself they would all be full
// and the picture would claim that nothing narrowed. A step's sentence sits
// between it and the one above ("71% of clicks were unique visitors"), so the
// rate is in words as well as in the length of a bar.
//
// The first bar is the brand colour and the rest are the same hue at a lighter
// step; every bar is labelled with its own name and number, so the colour is a
// second signal and never the meaning.

export function Funnel({
  steps,
  className,
}: {
  steps: readonly FunnelInput[]
  className?: string
}) {
  const derived = funnelSteps(steps)

  if (derived.length === 0) {
    return null
  }

  // The card's accessible name, built from the same numbers the bars draw.
  const label = derived
    .map((step) => `${step.label}: ${formatCount(step.value)}`)
    .join(", ")

  return (
    <ol
      role="img"
      aria-label={`${label}. Each step is a share of the one above it.`}
      className={cn("space-y-3", className)}
    >
      {derived.map((step, index) => (
        <li key={step.label}>
          {step.note === null ? null : (
            <p className="mb-2 flex items-center gap-1.5 text-caption text-text-subtle">
              <span aria-hidden="true" className="h-px w-3 bg-border-strong" />
              {step.note}
            </p>
          )}

          <div className="flex items-baseline justify-between gap-3">
            <span className="text-dense text-text-muted">{step.label}</span>
            <span className="tabular text-dense font-medium text-foreground">
              {formatCount(step.value)}
            </span>
          </div>

          <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-surface-muted">
            <div
              className={cn(
                "h-full rounded-full",
                index === 0 ? "bg-brand-600" : "bg-brand-500",
              )}
              style={{ width: `${Math.max(step.ofFirst * 100, step.value > 0 ? 2 : 0)}%` }}
            />
          </div>
        </li>
      ))}
    </ol>
  )
}
