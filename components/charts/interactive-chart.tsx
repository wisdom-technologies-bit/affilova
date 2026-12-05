"use client"

import { useId, useState } from "react"
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react"

import { axisTicks, signedAxisTicks, slotPlot, type Axis } from "@/components/affiliate/chart-geometry"
import { monotonePath } from "@/components/charts/derive"
import { formatCount } from "@/lib/affiliate/definitions"
import { formatLagosDate } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"
import { CHART_PALETTE, GRADIENT } from "@/lib/design/tokens"
import { cn } from "@/lib/utils"

import { indexAtPointer, isChartKey, moveCursor, tooltipLeft } from "./chart-cursor"

// The plot every chart in the product draws through.
//
// There is one of these, not six. The affiliate clicks chart, the affiliate
// orders chart, the merchant sales chart and the merchant orders chart differ in
// what they plot and in whether they draw a line or a bar; everything else about
// them (the labelled y axis, the gridlines, the crosshair, the tooltip, the
// keyboard cursor, the live region) is the same thing and lives here, so a fix
// lands in all of them or in none.
//
// What the layer guarantees:
//   * four or five labelled ticks, in the chart's own unit (a count, or naira);
//   * a monotone curve, so the line never rises above a day's real value
//     between two days (see monotonePath);
//   * a crosshair that snaps to the nearest day, with a filled marker on every
//     series at that day and one dark tooltip naming each series and its value;
//   * the tooltip is clamped inside the plot, so it cannot hang off a 390px
//     screen;
//   * one tab stop. Left and right walk the days, Home and End jump to the ends,
//     Escape clears, and the day under the cursor is announced through a polite
//     live region;
//   * a tap selects a day and the reading stays, because a finger that lifts is
//     not a pointer that left;
//   * motion only when the person allows it: the line draws itself in 700ms and
//     the bars rise in a 30ms stagger, and under prefers-reduced-motion the CSS
//     that does that is not in the stylesheet at all.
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
  /**
   * What the emphasised bar is worth, in words, for the small label above it:
   * "9 orders". Written by the caller, which knows the unit.
   */
  peakText?: string
  /**
   * The value the bars start from, and the line the axis labels as zero. Omit
   * for the usual chart that starts at nothing. Pass it for a series that can go
   * negative, such as a reconciliation difference: the axis then runs below zero
   * and a bar points up or down from this line.
   */
  baseline?: number
  /** What the zero line means, in two or three words: "No difference". */
  baselineLabel?: string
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

/** One bar, in the plot's percentages, ready to be an HTML block. */
interface BarBlock {
  left: number
  width: number
  /** How far up the box the bar starts, as a percentage from the bottom. */
  bottom: number
  height: number
}

/**
 * Bars across the plot, each the centre of its own day slot.
 *
 * The geometry is the same slot grid the crosshair uses, so a bar and its
 * marker sit in the same place. The gap is a third of the slot, which is what
 * leaves room for a rounded top without the bars reading as one block.
 */
function barBlocks(values: readonly number[], axis: Axis, bottom: number): BarBlock[] {
  if (values.length === 0) {
    return []
  }

  const slot = 100 / values.length
  const width = slot * 0.62
  const range = axis.top - bottom

  const place = (value: number): number =>
    range <= 0 ? 0 : Math.max(0, Math.min(100, ((value - bottom) / range) * 100))

  return values.map((value, index) => {
    const start = place(bottom)
    const end = place(value)

    return {
      left: index * slot + (slot - width) / 2,
      width,
      bottom: Math.min(start, end),
      height: Math.abs(end - start),
    }
  })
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
  peakText,
  baseline = 0,
  baselineLabel,
}: InteractiveChartProps) {
  const [active, setActive] = useState<number | null>(initialIndex)
  const hintId = useId()
  const gradientId = `chart-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const hatchId = `chart-hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`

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
  const lowest = plotted.reduce(
    (best, values) => values.reduce((inner, value) => Math.min(inner, value), best),
    0,
  )
  // A series that goes below zero gets an axis that does: the zero line sits
  // inside the plot and every bar points away from it. A series that never goes
  // below zero gets the axis it always had.
  const signed = lowest < 0
  const axis: Axis & { bottom: number } = signed
    ? signedAxisTicks(Math.max(Math.abs(lowest), largest))
    : { ...axisTicks(largest, { integer: kind === "count" }), bottom: 0 }
  const plots = plotted.map((values) => slotPlot(values, axis.top, 100, 100, axis.bottom))
  const bars =
    variant === "bars" && plotted[0] !== undefined ? barBlocks(plotted[0], axis, baseline) : []

  /** A value's place in the box, as a percentage from the top. */
  const topPercent = (value: number): number =>
    axis.top - axis.bottom <= 0
      ? 100
      : 100 - ((value - axis.bottom) / (axis.top - axis.bottom)) * 100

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

  const last = plots[0]?.[count - 1]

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
              style={{ top: `${topPercent(tick)}%` }}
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
              {/* Built from the tokens, never written by hand. */}
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                {GRADIENT.chartFill.stops.map((stop, index) => (
                  <stop
                    key={index}
                    offset={stop.at}
                    style={{ stopColor: `hsl(var(${stop.colour.cssVar}))`, stopOpacity: stop.alpha }}
                  />
                ))}
              </linearGradient>

              {/* The peak bar's hatch: an SVG pattern, not a gradient, drawn in
                  two measured brand steps. It marks one bar and changes no
                  value: the bar keeps its true height. */}
              <pattern
                id={hatchId}
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="6"
                  stroke="hsl(var(--brand-500))"
                  strokeWidth="2"
                />
              </pattern>
            </defs>

            {axis.ticks
              .filter((tick) => tick !== 0)
              .map((tick) => (
                <line
                  key={tick}
                  x1={0}
                  x2={100}
                  y1={topPercent(tick)}
                  y2={topPercent(tick)}
                  className="stroke-border"
                  strokeWidth={1}
                  strokeDasharray="2 3"
                  vectorEffect="non-scaling-stroke"
                />
              ))}

            {/* The line the values are read against, labelled in words. */}
            <line
              x1={0}
              x2={100}
              y1={topPercent(baseline)}
              y2={topPercent(baseline)}
              className="stroke-border-strong"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />

            {variant === "bars" ? null : (
              <>
                <path
                  d={`${monotonePath(plots[0])} L${(plots[0][count - 1]?.x ?? 100).toFixed(2)} 100 L${(plots[0][0]?.x ?? 0).toFixed(2)} 100 Z`}
                  fill={`url(#${gradientId})`}
                  stroke="none"
                  className="chart-fade-in"
                />

                {series.map((entry, index) => {
                  const palette = CHART_PALETTE[index % CHART_PALETTE.length]
                  const solid = palette.dash === "none"

                  return (
                    <path
                      key={entry.name}
                      d={monotonePath(plots[index])}
                      fill="none"
                      stroke={palette.hex}
                      strokeWidth={solid ? 2.5 : 2}
                      strokeDasharray={solid ? undefined : palette.dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                      // The solid primary line draws itself; a dashed series
                      // fades, because its dashes are its identity and a dash
                      // offset animation would break them.
                      pathLength={solid ? 1 : undefined}
                      className={solid ? "chart-draw" : "chart-fade-in"}
                    />
                  )
                })}
              </>
            )}
          </svg>

          {/* The zero line's own words, so a bar's direction is never a guess. */}
          {baselineLabel === undefined ? null : (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1 -translate-y-1/2 rounded-sm bg-background/90 px-1 text-caption text-text-subtle"
              style={{ top: `${topPercent(baseline)}%` }}
            >
              {baselineLabel}
            </span>
          )}

          {variant === "bars" ? (
            <div aria-hidden="true" className="absolute inset-0">
              {bars.map((bar, index) => {
                const emphasized = index === emphasizeIndex

                return (
                  <span
                    key={days[index]}
                    className={cn(
                      "bar-grow absolute rounded-t-[3px]",
                      // The peak bar is the dark brand colour under a hatch; the
                      // rest carry the bar gradient token. Neither changes a
                      // height: the accent is emphasis, not exaggeration.
                      emphasized ? "bg-brand-800" : "bg-bar-gradient",
                    )}
                    style={
                      {
                        left: `${bar.left}%`,
                        width: `${bar.width}%`,
                        bottom: `${bar.bottom}%`,
                        height: `${bar.height}%`,
                        "--bar-index": index,
                      } as CSSProperties
                    }
                  >
                    {emphasized ? (
                      <svg
                        className="absolute inset-0 h-full w-full rounded-t-[3px]"
                        preserveAspectRatio="none"
                      >
                        <rect width="100%" height="100%" fill={`url(#${hatchId})`} />
                      </svg>
                    ) : null}
                  </span>
                )
              })}

              {peakText === undefined || emphasizeIndex === undefined || bars[emphasizeIndex] === undefined
                ? null
                : (() => {
                    const peak = bars[emphasizeIndex]
                    const middle = peak.left + peak.width / 2

                    return (
                      <span
                        className="pointer-events-none absolute whitespace-nowrap rounded-full bg-brand-800 px-1.5 py-0.5 text-caption font-medium text-white"
                        style={{
                          left: `clamp(34px, ${middle}%, calc(100% - 34px))`,
                          // Above the bar, and never above the top of the plot.
                          bottom: `min(${peak.height}%, calc(100% - 22px))`,
                          transform: "translate(-50%, -6px)",
                        }}
                      >
                        {peakText}
                      </span>
                    )
                  })()}
            </div>
          ) : null}

          {variant === "area" && last === undefined ? null : variant === "area" && last !== undefined ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${last.x}%`, top: `${last.y}%` }}
            >
              {/* A soft ring around the last day. It breathes only when the
                  person allows motion; the class does nothing otherwise. */}
              <span className="marker-pulse absolute inset-0 rounded-full bg-brand-500/40" />
              <span className="absolute inset-0 rounded-full bg-brand-600 ring-2 ring-background" />
            </span>
          ) : null}

          {current === null ? null : (
            <>
              {/* The crosshair: dashed, so it never reads as a gridline. */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-0 border-l border-dashed border-border-strong"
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
                      top: `${topPercent(value)}%`,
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
                <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-foreground" />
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
