import { useId } from "react"

import { GRADIENT } from "@/lib/design/tokens"
import { cn } from "@/lib/utils"

import { sparklineGeometry } from "./derive"

// A metric card's shape, at 64 by 28 pixels.
//
// A sparkline is a picture of the same days the card's number is a total of, so
// it is drawn from that series and from nothing else. It has no axis, no label
// and no tooltip, and it is `aria-hidden`: the value beside it is already text,
// and the card carries one visually hidden sentence naming the highest day, so a
// screen reader gets the fact without being read a path.
//
// Below three points there is no shape to draw, so nothing is drawn: two points
// are a slope between two accidents, and one is a dot pretending to be a trend.
// The slot keeps its height either way, so a row of cards stays level.
//
// The fill is the `chartFill` gradient token, read from lib/design/tokens.ts
// rather than written here, so the SVG and the CSS custom property cannot drift.

const WIDTH = 64
const HEIGHT = 28

export function Sparkline({
  values,
  className,
}: {
  /** The daily series for the card's metric, oldest day first. */
  values: readonly number[]
  className?: string
}) {
  const geometry = sparklineGeometry(values)
  const gradientId = `spark-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`

  if (geometry === null) {
    return <span aria-hidden="true" className={cn("block h-7 w-16 shrink-0", className)} />
  }

  return (
    <span
      aria-hidden="true"
      data-sparkline="true"
      className={cn("relative block h-7 w-16 shrink-0", className)}
      style={{ width: WIDTH, height: HEIGHT }}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            {GRADIENT.chartFill.stops.map((stop, index) => (
              <stop
                key={index}
                offset={stop.at}
                style={{ stopColor: `hsl(var(${stop.colour.cssVar}))`, stopOpacity: stop.alpha }}
              />
            ))}
          </linearGradient>
        </defs>

        <path d={geometry.fill} fill={`url(#${gradientId})`} stroke="none" />
        <path
          d={geometry.line}
          fill="none"
          stroke="hsl(var(--brand-600))"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {/* The end dot is HTML rather than a circle inside a stretched SVG: a
          circle in a 100x100 box drawn into 64x28 becomes an ellipse. */}
      <span
        className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-600 ring-2 ring-background"
        style={{ left: `${geometry.end.x}%`, top: `${geometry.end.y}%` }}
      />
    </span>
  )
}
