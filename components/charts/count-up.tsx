"use client"

import { useEffect, useRef, useState } from "react"

import { formatNaira } from "@/lib/catalog/money"
import { cn } from "@/lib/utils"
import { prefersReducedMotion } from "@/hooks/use-reduced-motion"

// The feature card's number, counted up once.
//
// Three things have to be true at the same time, and they pull against each
// other:
//
//   1. the server renders the real figure, so a page with no JavaScript, or a
//      screenshot of the first paint, shows the money and not a zero;
//   2. the number never changes the layout, so the cumulative layout shift stays
//      at zero while it counts;
//   3. a person who asked their system for less motion never sees it move.
//
// The first is why the figure is in the markup and the animation is not. The
// second is why the box is sized by an invisible copy of the final figure and
// the counting digits are laid over it, left-aligned: the width is the final
// width from the first frame to the last, whatever the digits say. The third is
// why the effect asks the media query before it schedules anything, rather than
// trusting a state value that starts false.
//
// The count starts when the page hydrates and runs for 600ms. The figure is
// correct before it and correct after it; the animation is an entrance, not a
// number that was ever in doubt.

const DURATION_MS = 600

export function CountUp({
  kobo,
  className,
}: {
  /** The amount in kobo, exactly as the read action returned it. */
  kobo: number
  className?: string
}) {
  const final = formatNaira(kobo)
  const [shown, setShown] = useState<string | null>(null)
  const frame = useRef<number | null>(null)

  useEffect(() => {
    if (prefersReducedMotion() || kobo === 0) {
      return undefined
    }

    const start = performance.now()
    const tick = (now: number): void => {
      const progress = Math.min(1, (now - start) / DURATION_MS)
      // Ease out cubic: fast at the start, settling on the real figure.
      const eased = 1 - Math.pow(1 - progress, 3)

      if (progress >= 1) {
        setShown(null)
        return
      }

      setShown(formatNaira(Math.round(kobo * eased)))
      frame.current = requestAnimationFrame(tick)
    }

    frame.current = requestAnimationFrame(tick)

    return () => {
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
      }
    }
  }, [kobo])

  return (
    <span className={cn("tabular relative inline-block", className)}>
      {/* The real figure: it sizes the box and it is what a screen reader reads,
          even while the digits above it are moving. */}
      <span className={shown === null ? undefined : "opacity-0"}>{final}</span>

      {shown === null ? null : (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 whitespace-nowrap">
          {shown}
        </span>
      )}
    </span>
  )
}
