"use client"

import { useId, useState } from "react"
import type { KeyboardEvent, PointerEvent } from "react"

import {
  areaPath,
  axisTicks,
  barRects,
  slotPlot,
  smoothPath,
  type BarRect,
} from "@/components/affiliate/chart-geometry"
import { formatCount } from "@/lib/affiliate/definitions"
import { formatLagosDate } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"
import { CHART_PALETTE, GRADIENT } from "@/lib/design/tokens"
import { cn } from "@/lib/utils"

import { indexAtPointer, isChartKey, moveCursor, tooltipLeft } from "./chart-cursor"

// The plot every chart in the product draws through.
//
// There is one of these, not three. The affiliate clicks chart, the affiliate
// orders chart and the merchant sales chart differ in what they plot and in
// whether they draw a line or a bar; everything else about them (the labelled
// y axis, the gridlines, the crosshair, the tooltip, the keyboard cursor, the
// live region) is the same thing and lives here, so a fix lands in all of them
// or in none.
//
// What the layer guarantees:
//   * four or five labelled ticks, in the chart's own unit (a count, or naira);
//   * a crosshair that snaps to the nearest day, with a filled marker on every
//     series at that day and one dark tooltip naming each series and its value;
//   * the tooltip is clamped inside the plot, so it cannot hang off a 390px
//     screen;
//   * one tab stop. Left and right walk the days, Home and End jump to the ends,
//     Escape clears, and the day under the cursor is announced through a polite
//     live region;
//   * a tap selects a day and the reading stays, because a finger that lifts is
//     not a pointer that left;
//   * no animation at all, so there is nothing to reduce.
//
// The height is a prop and never a measurement: the caller passes the same class
// in the loaded, loading and empty states, which is what keeps the layout still
// when the numbers land.

/** The unit a series is counted in. */
export type ChartKind = "count" | "money"

/** One line or one bar: its name, its unit and its value for each day. */
export interface ChartSeries {
  name: string
  kind: ChartKind
  values: readonly number[]
}

export interface InteractiveChartProps {
  /** The days, in order, as "YYYY-MM-DD". */
  days: readonly string[]
  /** The series drawn, in the order the legend lists them. */
  series: readonly ChartSeries[]
  /** Values the tooltip reports without drawing them. */
  detail?: readonly ChartSeries[]
  variant: "area" | "bars"
  /** The plot's height. The same class in every state, or the page moves. */
  heightClass: string
  /** The chart's accessible name: what it shows, in numbers. */
  label: string
  /** The day the cursor starts on. Used by the review pages, which have no script. */
  initialIndex?: number | null
  /** The bar drawn in the accent: the busiest day, on a bar chart. */
  emphasizeIndex?: number
}

const HINT = "Use the left and right arrow keys to read each day. Home and end jump to the ends. Escape clears the reading."

const AXIS_WIDTH = "w-14 sm:w-16"

function formatValue(kind: ChartKind, value: number): string {
  return kind === "money" ? formatNaira(value) : formatCount(value)
}

/** A tick, in the chart's unit. Money ticks are whole naira, so they stay short. */
function formatTick(kind: ChartKind, value: number): string {
  return kind === "money" ? formatNaira(Math.round(value) * 100) : formatCount(value)
}

function day(value: string): string {
  return formatLagosDate(`${value}T12:00:00Z`)
}

export function InteractiveChart({
  days,
  series,
  detail = [],
  variant,
  heightClass,
  label,
  initialIndex = null,
  emphasizeIndex,
}: InteractiveChartProps) {
  const [active, setActive] = useState<number | null>(initialIndex)
  const hintId = useId()
  const gradientId = `chart-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`

  if (days.length === 0 || series.length === 0) {
    return null
  }

  const count = days.length
  const kind = series[0].kind
  // Geometry is done in the unit the axis is labelled in: counts as they are, and
  // money in whole naira, because a kobo axis would label ₦0 to ₦4,600,000 for a
  // chart whose tallest day is ₦46,000. The tooltip still prints the exact kobo.
  const inAxisUnit = (value: number): number => (kind === "money" ? value / 100 : value)
  const plotted = series.map((entry) => entry.values.map(inAxisUnit))
  const largest = plotted.reduce(
    (best, values) => values.reduce((inner, value) => Math.max(inner, value), best),
    0,
  )
  const axis = axisTicks(largest, { integer: kind === "count" })
  const plots = plotted.map((values) => slotPlot(values, axis.top))
  const bars: BarRect[] =
    variant === "bars" && plotted[0] !== undefined ? barRects(plotted[0], axis.top) : []

  const rows = [...series, ...detail]
  const current = active === null ? null : Math.min(Math.max(active, 0), count - 1)
  const center = current === null ? 0 : ((current + 0.5) / count) * 100

  const announcement =
    current === null
      ? ""
      : `${day(days[current])}. ${rows
          .map((entry) => `${entry.name} ${formatValue(entry.kind, entry.values[current] ?? 0)}`)
          .join(". ")}.`

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!isChartKey(event.key)) {
      return
    }

    event.preventDefault()
    setActive(moveCursor(current, event.key, count))
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    const box = event.currentTarget.getBoundingClientRect()

    setActive(indexAtPointer(event.clientX, box, count))
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    const box = event.currentTarget.getBoundingClientRect()

    setActive(indexAtPointer(event.clientX, box, count))
  }

  return (
    <div className="relative">
      <div className="flex gap-2">
        {/* The axis, in text beside the plot rather than inside it: the SVG is
            stretched horizontally, and a label inside it would stretch too. */}
        <div aria-hidden="true" className={cn("relative shrink-0", AXIS_WIDTH, heightClass)}>
          {axis.ticks.map((tick) => (
            <span
              key={tick}
              className="tabular absolute right-0 -translate-y-1/2 text-caption text-text-subtle"
              style={{ top: `${100 - (tick / axis.top) * 100}%` }}
            >
              {formatTick(kind, tick)}
            </span>
          ))}
        </div>

        <div
          role="img"
          aria-label={label}
          aria-describedby={hintId}
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            setActive((value) => value ?? count - 1)
          }}
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerLeave={(event) => {
            // A finger that lifts has not left: the reading stays until the next
            // tap, another day or Escape.
            if (event.pointerType !== "touch") {
              setActive(null)
            }
          }}
          className={cn("focus-ring relative min-w-0 flex-1 touch-pan-y rounded-sm", heightClass)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              {/* Built from the token, never written by hand. */}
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

            {axis.ticks
              .filter((tick) => tick > 0)
              .map((tick) => (
                <line
                  key={tick}
                  x1={0}
                  x2={100}
                  y1={100 - (tick / axis.top) * 100}
                  y2={100 - (tick / axis.top) * 100}
                  className="stroke-border"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              ))}

            {variant === "bars" ? (
              <>
                <line
                  x1={0}
                  x2={100}
                  y1={100}
                  y2={100}
                  className="stroke-border"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
                {bars.map((bar, index) => (
                  <rect
                    key={days[index]}
                    x={bar.x}
                    y={bar.y}
                    width={bar.width}
                    height={Math.max(bar.height, (series[0].values[index] ?? 0) === 0 ? 0 : 1.5)}
                    rx={1.2}
                    className={index === emphasizeIndex ? "fill-brand-600" : "fill-brand-100"}
                  />
                ))}
              </>
            ) : (
              <>
                <path d={areaPath(plots[0])} fill={`url(#${gradientId})`} stroke="none" />
                {series.map((entry, index) => {
                  const palette = CHART_PALETTE[index % CHART_PALETTE.length]

                  return (
                    <path
                      key={entry.name}
                      d={smoothPath(plots[index])}
                      fill="none"
                      stroke={palette.hex}
                      strokeWidth={2}
                      strokeDasharray={palette.dash === "none" ? undefined : palette.dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  )
                })}
              </>
            )}
          </svg>

          {current === null ? null : (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-px bg-border-strong"
                style={{ left: `${center}%` }}
              />

              {series.map((entry, index) => {
                const palette = CHART_PALETTE[index % CHART_PALETTE.length]
                const value = entry.values[current] ?? 0

                return (
                  <span
                    key={entry.name}
                    aria-hidden="true"
                    className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background"
                    style={{
                      left: `${center}%`,
                      top: `${100 - (value / axis.top) * 100}%`,
                      backgroundColor: palette.hex,
                    }}
                  />
                )
              })}

              {/* Decoration with a job: every number in it is in the table the
                  frame holds, and the same sentence is in the live region. */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1 z-10 rounded-lg bg-foreground px-3 py-2 text-caption text-background shadow-overlay [--tip-w:11rem] sm:[--tip-w:13rem]"
                style={{ left: tooltipLeft(center), width: "var(--tip-w)" }}
              >
                <p className="font-medium">{day(days[current])}</p>
                <dl className="mt-1 space-y-0.5">
                  {rows.map((entry) => (
                    <div key={entry.name} className="flex justify-between gap-3">
                      <dt className="text-white/80">{entry.name}</dt>
                      <dd className="tabular">{formatValue(entry.kind, entry.values[current] ?? 0)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mt-2 flex gap-2">
        <span aria-hidden="true" className={cn("shrink-0", AXIS_WIDTH)} />
        <div className="flex min-w-0 flex-1 justify-between text-caption text-text-subtle">
          <span>{day(days[0])}</span>
          <span>{day(days[count - 1])}</span>
        </div>
      </div>

      <p id={hintId} className="sr-only">
        {HINT}
      </p>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}
