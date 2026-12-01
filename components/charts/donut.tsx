"use client"

import { useState } from "react"

import { formatNaira } from "@/lib/catalog/money"
import { cn } from "@/lib/utils"

import { compactNaira, donutSegments } from "./derive"

// A ring with a figure in the middle, and a legend that carries every amount.
//
// The ring is decoration with a job: it shows at a glance how a total splits.
// It is never the only place a fact lives, so:
//   * the middle prints a compact figure (₦158.7k), because a full amount is
//     wider than the hole and used to overflow it;
//   * the legend beside it writes every part's name, its exact amount and its
//     share, so a greyscale printout and a screen reader both get the whole
//     answer;
//   * pointing at or focusing a legend row lifts its arc and puts that part's
//     amount in the middle, so the ring can be interrogated without a mouse.
//
// The geometry is in the ring's own pixels: a 96px box, a 36px radius, a 12px
// stroke and a 3px gap between segments, with room made for the round caps.

const SIZE = 96
const RADIUS = 36
const STROKE = 12
const GAP = 3

export interface DonutPart {
  label: string
  amountKobo: number
  /** The arc's colour, as a Tailwind stroke class on a measured token. */
  arcClass: string
  /** The legend's swatch, as a Tailwind background class on the same token. */
  swatchClass: string
}

export function Donut({
  parts,
  centreLabel,
  ariaLabel,
  className,
}: {
  parts: readonly DonutPart[]
  /** The word under the centre figure: "Total". */
  centreLabel: string
  /** What the ring is, in words with both numbers. */
  ariaLabel: string
  className?: string
}) {
  const [active, setActive] = useState<number | null>(null)
  const amounts = parts.map((part) => part.amountKobo)
  const total = amounts.reduce((sum, amount) => sum + Math.abs(amount), 0)
  const arcs = donutSegments(amounts, { radius: RADIUS, strokeWidth: STROKE, gap: GAP })
  const empty = total === 0
  const shown = active === null ? null : parts[active]
  const shownAmount = shown === null ? total : Math.abs(shown.amountKobo)
  const centreValue = empty ? "None" : compactNaira(shownAmount)
  const centreCaption =
    shown === null || empty ? centreLabel : `${Math.round((shownAmount / total) * 100)}%`

  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3", className)}>
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          role="img"
          aria-label={ariaLabel}
          className="h-full w-full -rotate-90"
        >
          {/* The track stays whatever the data says, so the card keeps its shape
              when one part is zero. */}
          <circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            strokeWidth={STROKE}
            className="stroke-surface-muted"
          />

          {arcs.map((arc, index) => (
            <circle
              key={parts[index]?.label ?? index}
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              strokeWidth={active === index ? STROKE + 2 : STROKE}
              strokeLinecap="round"
              strokeDasharray={arc.dash}
              strokeDashoffset={arc.offset}
              className={cn(
                parts[index]?.arcClass ?? "stroke-brand-600",
                "transition-[stroke-width,opacity] duration-150",
                active === null || active === index ? "opacity-100" : "opacity-45",
              )}
              onPointerEnter={() => setActive(index)}
              onPointerLeave={() => setActive(null)}
            />
          ))}
        </svg>

        {/* The figure in the hole. Compact, and always backed by the legend. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
        >
          <span className="max-w-[76px] truncate text-caption text-text-subtle">
            {centreCaption}
          </span>
          <span className="tabular text-dense font-medium text-foreground">{centreValue}</span>
        </div>
      </div>

      <ul className="min-w-0 flex-1 basis-28 space-y-1">
        {parts.map((part, index) => (
          <li key={part.label}>
            <button
              type="button"
              onPointerEnter={() => setActive(index)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
              className={cn(
                "focus-ring flex min-h-control-md w-full items-center gap-2 rounded-control px-1 text-left transition-colors duration-150",
                active === index ? "bg-surface-subtle" : "hover:bg-surface-subtle",
              )}
            >
              <span
                aria-hidden="true"
                className={cn("h-2 w-2 shrink-0 rounded-full", part.swatchClass)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-caption text-text-muted">{part.label}</span>
                <span className="tabular block text-caption font-medium text-foreground">
                  {formatNaira(part.amountKobo)}
                </span>
              </span>
              <span className="tabular shrink-0 text-caption text-text-subtle">
                {empty ? "" : `${Math.round((Math.abs(part.amountKobo) / total) * 100)}%`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
