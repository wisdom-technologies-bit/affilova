// The arithmetic behind the chart kit, with no React in it.
//
// Every figure a chart draws is either a number the read action already
// returned or a value derived from those numbers here. Nothing in this file
// reads the clock, the environment or the database, so every branch is
// table-tested in ./derive.test.ts.
//
// The rule the whole pass hangs on: a chart may be richer, but it may never
// invent. A ratio is a division of two returned totals, a day-of-week total is a
// sum of returned days, and a share is a returned amount over a returned total.
// Where a comparison would need a previous period the read does not return, this
// file has no function for it at all.

import { isLagosDay } from "@/lib/dates/lagos"

const KAIRO_PER_NAIRA = 100

// ---------------------------------------------------------------------------
// Compact money
// ---------------------------------------------------------------------------

/**
 * Kobo as a short naira figure, for the middle of a ring: ₦158.7k, ₦2.1m, ₦940.
 *
 * The full amount is always written in words beside the ring, so this is a
 * caption and never the only place a number lives. The rounding is stated
 * because a reader is owed the rule: below ₦1,000 it is whole naira, rounded
 * half up; below ₦1,000,000 it is thousands to one decimal place; below
 * ₦1,000,000,000 it is millions; above that it is billions. A trailing ".0" is
 * dropped, so ₦2.0m reads as ₦2m. The figure never grows past eight characters,
 * which is what keeps it inside the hole of an 88px ring.
 *
 * A negative amount keeps its sign in front of the symbol, the same way
 * formatNaira writes it.
 */
export function compactNaira(kobo: number): string {
  if (!Number.isInteger(kobo)) {
    throw new TypeError("compactNaira expects an integer number of kobo")
  }

  const negative = kobo < 0
  const absolute = Math.abs(kobo)
  const sign = negative ? "-" : ""

  if (absolute < 1_000 * KAIRO_PER_NAIRA) {
    // Whole naira, rounded half up, from an integer: (kobo + 50) / 100.
    return `${sign}₦${Math.floor((absolute + 50) / KAIRO_PER_NAIRA).toLocaleString("en-GB")}`
  }

  if (absolute < 1_000_000 * KAIRO_PER_NAIRA) {
    return `${sign}₦${oneDecimal(absolute / (1_000 * KAIRO_PER_NAIRA))}k`
  }

  if (absolute < 1_000_000_000 * KAIRO_PER_NAIRA) {
    return `${sign}₦${oneDecimal(absolute / (1_000_000 * KAIRO_PER_NAIRA))}m`
  }

  return `${sign}₦${oneDecimal(absolute / (1_000_000_000 * KAIRO_PER_NAIRA))}b`
}

/** A number to one decimal place, with a trailing ".0" removed. */
function oneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10

  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

// ---------------------------------------------------------------------------
// Sparkline
// ---------------------------------------------------------------------------

/** A sparkline's path, its fill and the dot at its last point, in a 0..1 box. */
export interface SparklineGeometry {
  /** The smooth line through every day, as a path in the 0..100 box. */
  line: string
  /** The same line closed to the baseline, so it can be filled. */
  fill: string
  /** Where the last day sits, for the end dot. */
  end: { x: number; y: number }
}

/** The fewest points a sparkline is drawn from. Below this it says nothing. */
export const SPARKLINE_MIN_POINTS = 3

/**
 * A sparkline through a series, in a 0..100 box inset by a margin.
 *
 * A sparkline is a shape, not a reading: it has no axis, no label and no
 * tooltip, so it is drawn from the same numbers as the card's value and nothing
 * else. A flat series draws a flat line in the middle of the box rather than on
 * the floor, which would read as "nothing happened" twice.
 */
export function sparklineGeometry(values: readonly number[], inset = 4): SparklineGeometry | null {
  if (values.length < SPARKLINE_MIN_POINTS) {
    return null
  }

  const largest = values.reduce((best, value) => (value > best ? value : best), 0)
  const smallest = values.reduce((best, value) => (value < best ? value : best), values[0])
  const span = largest - smallest
  const top = inset
  const bottom = 100 - inset
  const step = 100 / (values.length - 1)

  const points = values.map((value, index) => ({
    x: index * step,
    // A series with no range sits in the middle of the box.
    y: span === 0 ? 50 : bottom - ((value - smallest) / span) * (bottom - top),
  }))

  return {
    line: monotonePath(points),
    fill: `${monotonePath(points)} L100 100 L0 100 Z`,
    end: points[points.length - 1],
  }
}

// ---------------------------------------------------------------------------
// The monotone curve
// ---------------------------------------------------------------------------

/** A point in a 0..100 box. */
interface Point {
  x: number
  y: number
}

/**
 * A monotone cubic curve through every point, as a path.
 *
 * This is Fritsch and Carlson's monotone interpolation, and the reason it is
 * here rather than the Catmull-Rom spline the first pass used is honesty: a
 * Catmull-Rom curve can overshoot between two days and draw a peak that never
 * happened. A monotone curve cannot. Between two points it is monotone in the
 * same direction as the data, so the line never rises above a local maximum or
 * falls below a local minimum, and the shape of the line is a claim the numbers
 * support.
 *
 * A flat run keeps its tangents at zero, so a flat series is a flat line and not
 * a ripple.
 */
export function monotonePath(points: readonly Point[]): string {
  if (points.length === 0) {
    return ""
  }

  const first = points[0]

  if (points.length === 1) {
    return `M${first.x.toFixed(2)} ${first.y.toFixed(2)}`
  }

  const count = points.length
  const widths: number[] = []
  const slopes: number[] = []

  for (let index = 0; index < count - 1; index += 1) {
    const width = points[index + 1].x - points[index].x
    widths.push(width === 0 ? 1 : width)
    slopes.push((points[index + 1].y - points[index].y) / (width === 0 ? 1 : width))
  }

  // The tangent at each point: one-sided at the ends, the average of the two
  // neighbouring slopes inside.
  const tangents: number[] = [slopes[0]]

  for (let index = 1; index < count - 1; index += 1) {
    const before = slopes[index - 1]
    const after = slopes[index]

    if (before * after <= 0) {
      // A turning point: a horizontal tangent, so the curve cannot overshoot.
      tangents.push(0)
      continue
    }

    const average = (before + after) / 2
    tangents.push((Math.sign(average) * Math.min(Math.abs(average), 3 * Math.min(Math.abs(before), Math.abs(after)))) || 0)
  }

  tangents.push(slopes[count - 2])

  const commands: string[] = [`M${first.x.toFixed(2)} ${first.y.toFixed(2)}`]

  for (let index = 0; index < count - 1; index += 1) {
    const current = points[index]
    const next = points[index + 1]
    const third = widths[index] / 3
    const firstControl = {
      x: current.x + third,
      y: current.y + tangents[index] * third,
    }
    const secondControl = {
      x: next.x - third,
      y: next.y - tangents[index + 1] * third,
    }

    commands.push(
      `C${firstControl.x.toFixed(2)} ${firstControl.y.toFixed(2)} ${secondControl.x.toFixed(
        2,
      )} ${secondControl.y.toFixed(2)} ${next.x.toFixed(2)} ${next.y.toFixed(2)}`,
    )
  }

  return commands.join(" ")
}

// ---------------------------------------------------------------------------
// Day of week, in Lagos
// ---------------------------------------------------------------------------

/** One weekday's total, with the days it was summed from. */
export interface WeekdayTotal {
  /** 1 is Monday, 7 is Sunday, as ISO 8601 counts. */
  weekday: number
  /** "Monday", in full: the cell's accessible name. */
  label: string
  /** The short label the cell prints. */
  short: string
  /** The sum of the metric over every day that fell on this weekday. */
  total: number
  /** How many days of the range fell on this weekday. */
  days: number
}

export const WEEKDAY_LABELS = [
  { weekday: 1, label: "Monday", short: "Mon" },
  { weekday: 2, label: "Tuesday", short: "Tue" },
  { weekday: 3, label: "Wednesday", short: "Wed" },
  { weekday: 4, label: "Thursday", short: "Thu" },
  { weekday: 5, label: "Friday", short: "Fri" },
  { weekday: 6, label: "Saturday", short: "Sat" },
  { weekday: 7, label: "Sunday", short: "Sun" },
] as const

const WEEKDAY_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Lagos",
  weekday: "short",
})

const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
}

/**
 * The Lagos weekday of a Lagos day, 1 for Monday to 7 for Sunday.
 *
 * The day arrives as "YYYY-MM-DD" and already names a Lagos calendar day. It is
 * read back through the Lagos zone at midday, which is unambiguous, so the
 * weekday is the one a person in Lagos would write on that date and not the one
 * a machine in another zone would.
 */
export function lagosWeekday(day: string): number {
  if (!isLagosDay(day)) {
    throw new Error(`lagosWeekday: not a Lagos day: ${day}`)
  }

  const name = WEEKDAY_FORMAT.format(new Date(`${day}T12:00:00Z`))
  const weekday = WEEKDAY_INDEX[name]

  if (weekday === undefined) {
    throw new Error(`lagosWeekday: unexpected weekday name: ${name}`)
  }

  return weekday
}

/**
 * Seven weekday totals, Monday first, from a daily series.
 *
 * Every day in the series is counted once, so the seven totals add up to the
 * series total. A weekday the range never touched keeps a zero and says it had
 * no days, which is a fact about the range rather than a missing value.
 */
export function dayOfWeekTotals<T extends { day: string }>(
  points: readonly T[],
  value: (point: T) => number,
): WeekdayTotal[] {
  const totals = WEEKDAY_LABELS.map((entry) => ({
    weekday: entry.weekday,
    label: entry.label,
    short: entry.short,
    total: 0,
    days: 0,
  }))

  for (const point of points) {
    const weekday = lagosWeekday(point.day)
    const slot = totals[weekday - 1]

    slot.total += value(point)
    slot.days += 1
  }

  return totals
}

/** The strongest of seven totals, and never less than 1, for a tint scale. */
export function weekdayPeak(totals: readonly WeekdayTotal[]): number {
  const largest = totals.reduce((best, entry) => (entry.total > best ? entry.total : best), 0)

  return largest <= 0 ? 1 : largest
}

/**
 * A tint step from 0 to 4 for a value against the peak.
 *
 * Five steps, so the strip has a visible gradient of intensity without a
 * continuous colour scale nobody can read off. Zero is its own step: a weekday
 * with no clicks is not "a little bit of clicks".
 */
export function tintStep(value: number, peak: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0 || peak <= 0) {
    return 0
  }

  const share = value / peak

  if (share >= 0.95) {
    return 4
  }

  if (share >= 0.7) {
    return 3
  }

  if (share >= 0.45) {
    return 2
  }

  return 1
}

// ---------------------------------------------------------------------------
// The funnel
// ---------------------------------------------------------------------------

/** One step of a funnel, as the caller states it. */
export interface FunnelInput {
  /** The step's name, as the card prints it: "Unique clicks". */
  label: string
  value: number
  /**
   * The plural noun the sentence between steps uses, where the label's own
   * lower case reads badly: "unique visitors" rather than "unique clicks".
   */
  noun?: string
}

/** One step of a funnel: its name, its value and how it relates to the step before. */
export interface FunnelStep {
  label: string
  value: number
  /** The value as a share of the first step, 0 to 1, never above 1. */
  ofFirst: number
  /**
   * The sentence between this step and the one before it, in words:
   * "71% of clicks were unique visitors". Null on the first step, which has
   * nothing above it to be a share of.
   */
  note: string | null
}

/**
 * A funnel from an ordered list of named counts.
 *
 * The bars share one scale, which is the first step's value: a funnel whose
 * bars were scaled to themselves would show three full bars and claim nothing
 * narrowed. The note between two steps is the later value over the earlier one,
 * rounded to a whole percent, so "71% of clicks were unique visitors" is a
 * division a reader can repeat.
 *
 * The first step's value is the divisor throughout. A first step of zero has no
 * funnel to draw, and every share is zero rather than a division by zero.
 */
export function funnelSteps(steps: readonly FunnelInput[]): FunnelStep[] {
  if (steps.length === 0) {
    return []
  }

  const first = Math.abs(steps[0].value)
  const nounOf = (step: FunnelInput): string => step.noun ?? step.label.toLowerCase()

  return steps.map((step, index) => {
    const previous = index === 0 ? null : steps[index - 1]
    const share = first === 0 ? 0 : Math.abs(step.value) / first

    return {
      label: step.label,
      value: step.value,
      ofFirst: Math.min(1, share),
      note:
        previous === null
          ? null
          : `${sharePercent(step.value, previous.value)}% of ${nounOf(previous)} were ${nounOf(step)}`,
    }
  })
}

function sharePercent(part: number, total: number): number {
  if (total === 0) {
    return 0
  }

  return Math.round((Math.abs(part) / Math.abs(total)) * 100)
}

// ---------------------------------------------------------------------------
// The donut
// ---------------------------------------------------------------------------

/** One arc of a ring, ready to be a `stroke-dasharray` and a `stroke-dashoffset`. */
export interface DonutSegmentGeometry {
  /** The arc's length in pixels of the ring, and the gap that follows it. */
  dash: string
  /** Where the arc starts, measured backwards from the top of the ring. */
  offset: string
  /** The arc's own length, before the caps were taken off. */
  length: number
  /** The part's share of the whole, 0 to 1. */
  share: number
}

/**
 * The arcs of a ring, with a real gap and room for rounded caps.
 *
 * The geometry is in the ring's own pixels, so the numbers in the options are
 * the numbers on screen: a 12px stroke and a 3px gap are 12 and 3 whatever the
 * SVG is scaled to. A round cap extends half a stroke past each end of the arc,
 * so the gap is not the distance between the dash ends: the arc is shortened by
 * the gap *and* by one stroke width, which is what makes two neighbouring
 * segments sit 3px apart instead of touching.
 *
 * A part with no share is dropped. When the whole is zero there is no ring to
 * divide, and the caller says so in words.
 */
export function donutSegments(
  parts: readonly number[],
  options: { radius: number; strokeWidth: number; gap: number },
): DonutSegmentGeometry[] {
  const { radius, strokeWidth, gap } = options
  const circumference = 2 * Math.PI * radius
  const total = parts.reduce((sum, part) => sum + Math.abs(part), 0)

  if (total <= 0 || circumference <= 0) {
    return []
  }

  let consumed = 0
  const arcs: DonutSegmentGeometry[] = []

  for (const part of parts) {
    const share = Math.abs(part) / total

    if (share <= 0) {
      continue
    }

    const raw = share * circumference
    const length = Math.max(0.01, raw - gap - strokeWidth)

    arcs.push({
      dash: `${length.toFixed(2)} ${(circumference - length).toFixed(2)}`,
      offset: `${(-consumed).toFixed(2)}`,
      length,
      share,
    })

    consumed += raw
  }

  return arcs
}

// ---------------------------------------------------------------------------
// A stacked share bar
// ---------------------------------------------------------------------------

/** One segment of a stacked bar: its words, its amount and its share. */
export interface ShareSegment {
  label: string
  amountKobo: number
  /** The whole percent this segment takes of the total, after rounding. */
  percent: number
}

/**
 * The parts of a total as segments that add up to exactly 100 percent.
 *
 * The rule, stated because a stacked bar that reads 33 + 33 + 33 is a lie: each
 * share is rounded down to a whole percent, and the percentages left over by the
 * flooring are handed out one each, largest remainder first, ties broken by the
 * order the segments arrive in. The result always sums to 100 for a non-zero
 * total, and the amounts still sum to the total exactly because they are the
 * amounts, untouched.
 *
 * A segment with a zero or negative amount is dropped: a slice of nothing is not
 * a slice, and the caller says in words which parts are missing.
 */
export function stackedShareSegments(
  parts: readonly { label: string; amountKobo: number }[],
): ShareSegment[] {
  const kept = parts.filter((part) => part.amountKobo > 0)
  const total = kept.reduce((sum, part) => sum + part.amountKobo, 0)

  if (total === 0) {
    return []
  }

  const exact = kept.map((part) => (part.amountKobo / total) * 100)
  const floors = exact.map((value) => Math.floor(value))
  let remaining = 100 - floors.reduce((sum, value) => sum + value, 0)

  const order = exact
    .map((value, index) => ({ index, remainder: value - floors[index] }))
    .sort((a, b) => (b.remainder === a.remainder ? a.index - b.index : b.remainder - a.remainder))

  const percents = [...floors]

  for (const entry of order) {
    if (remaining <= 0) {
      break
    }

    percents[entry.index] += 1
    remaining -= 1
  }

  return kept.map((part, index) => ({
    label: part.label,
    amountKobo: part.amountKobo,
    percent: percents[index],
  }))
}

// ---------------------------------------------------------------------------
// Small shared helpers
// ---------------------------------------------------------------------------

/** The index of the largest value in a series, or 0 when it is empty or flat. */
export function peakIndex(values: readonly number[]): number {
  let best = 0

  for (let index = 1; index < values.length; index += 1) {
    if (values[index] > values[best]) {
      best = index
    }
  }

  return best
}

/** A count with its noun, in words: "9 orders", "1 order". */
export function countWithNoun(value: number, singular: string, plural = `${singular}s`): string {
  return `${value.toLocaleString("en-GB")} ${value === 1 ? singular : plural}`
}
