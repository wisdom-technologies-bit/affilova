import Link from "next/link"
import type { ReactNode } from "react"

import type { IconComponent } from "@/components/ds/icons"
import { cn } from "@/lib/utils"

// One fact per card, on a tint.
//
// The tint is the second signal, never the first: the heading says what the card
// is about and the icon repeats it. Each fact is a sentence from a constant, so
// the card cannot say a number the product does not use.
//
// The disc is 40px with a 20px mark, which is the size the dashboard's KPI cards
// use for the same job: a small coloured anchor for the eye at the top of a card
// that is otherwise type.

export type TintTone = "green" | "blue" | "violet" | "amber" | "rose" | "neutral"

const DISC: Record<TintTone, string> = {
  green: "bg-tint-green-bg text-tint-green-fg",
  blue: "bg-tint-blue-bg text-tint-blue-fg",
  violet: "bg-tint-violet-bg text-tint-violet-fg",
  amber: "bg-tint-amber-bg text-tint-amber-fg",
  rose: "bg-tint-rose-bg text-tint-rose-fg",
  neutral: "bg-tint-neutral-bg text-tint-neutral-fg",
}

export function TintCard({
  tone,
  icon: Icon,
  title,
  facts,
  className,
}: {
  tone: TintTone
  icon: IconComponent
  title: string
  facts: readonly string[]
  className?: string
}) {
  return (
    <div className={cn("rounded-2xl border border-border bg-background p-6 shadow-card", className)}>
      <span className={cn("inline-flex h-10 w-10 items-center justify-center rounded-full", DISC[tone])}>
        <Icon aria-hidden="true" size="md" />
      </span>
      <h3 className="mt-4 text-h3 text-foreground">{title}</h3>
      <ul className="mt-3 space-y-2">
        {facts.map((fact) => (
          <li key={fact} className="flex gap-2 text-dense text-text-muted">
            <span aria-hidden="true" className="select-none text-text-subtle">
              ·
            </span>
            <span>{fact}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A step in a numbered sequence: the number, a mark, a title and one line. */
export function StepItem({
  number,
  icon: Icon,
  title,
  children,
}: {
  number: number
  icon: IconComponent
  title: string
  children: ReactNode
}) {
  return (
    <li className="flex gap-4">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
        <Icon aria-hidden="true" size="md" />
      </span>
      <div className="min-w-0">
        <p className="text-caption font-medium text-text-subtle">
          {String(number).padStart(2, "0")}
        </p>
        <h3 className="text-h3 text-foreground">{title}</h3>
        <p className="mt-1 text-dense text-text-muted">{children}</p>
      </div>
    </li>
  )
}
