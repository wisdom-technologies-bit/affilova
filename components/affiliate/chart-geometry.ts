// The arithmetic behind the two charts and the donut, with no React in it.
//
// Everything here is pure: given numbers, it returns a path string or a rounded
// axis maximum. That is deliberate, because the shapes are the part that is hard
// to eyeball in a review: a unit test can assert that a flat series is a flat
// line, that a single point is centred, and that the axis maximum never cuts the
// tallest bar off.
//
// The charts are drawn as plain SVG rather than through a chart library. The
// reason is in docs/design-system.md: the review screenshots are static HTML with
// no JavaScript, and a client-only chart renders as an empty box in them. Plain
// SVG is also zero kilobytes of client JavaScript, which is the weight rule in
// docs/icons.md.

/** A point in the chart's own coordinate space. */
export interface Plotted {
  x: number
  y: number
}

/** The largest value in a series, and never less than 1, so a flat zero line still draws. */
export function axisMaximum(values: readonly number[]): number {
  const largest = values.reduce((best, value) => (value > best ? value : best), 0)

  return largest <= 0 ? 1 : largest
}

/**
 * A rounded maximum for the y axis: 1, 2, 5, 10, 20, 50, 100 and so on, at or
 * above the largest value. A gridline then always lands on a number a person can
 * read without arithmetic.
 */
export function niceMaximum(values: readonly number[]): number {
  const largest = axisMaximum(values)

  if (largest <= 5) {
    return Math.ceil(largest)
  }

  const magnitude = Math.pow(10, Math.floor(Math.log10(largest)))
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= largest) ?? 10

  return Math.round(step * magnitude)
}

/**
 * A day's place in a 0..100 box, top-left origin.
 *
 * One point sits in the middle: a line of one point is a dot in the centre, not a
 * line down the left edge.
 */
export function plot(
  values: readonly number[],
  max: number,
  width = 100,
  height = 100,
): Plotted[] {
  const step = values.length <= 1 ? 0 : width / (values.length - 1)

  return values.map((value, index) => ({
    x: values.length <= 1 ? width / 2 : index * step,
    y: height - (value / max) * height,
  }))
}

/**
 * A path through the points, smoothed.
 *
 * The curve is a Catmull-Rom spline converted to cubic beziers, with the tension
 * fixed at 1/6, which is the standard form and the one that never overshoots a
 * local extreme by more than a hair. It is a *shape*, not a claim: every value it
 * passes through is a real day, and the table beside it states them exactly.
 */
export function smoothPath(points: readonly Plotted[]): string {
  if (points.length === 0) {
    return ""
  }

  if (points.length === 1) {
    return `M${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
  }

  const commands: string[] = [`M${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`]

  for (let index = 0; index < points.length - 1; index += 1) {
    const previous = points[index - 1] ?? points[index]
    const current = points[index]
    const next = points[index + 1]
    const after = points[index + 2] ?? next

    const firstControl = {
      x: current.x + (next.x - previous.x) / 6,
      y: current.y + (next.y - previous.y) / 6,
    }
    const secondControl = {
      x: next.x - (after.x - current.x) / 6,
      y: next.y - (after.y - current.y) / 6,
    }

    commands.push(
      `C${firstControl.x.toFixed(2)} ${firstControl.y.toFixed(2)} ${secondControl.x.toFixed(
        2,
      )} ${secondControl.y.toFixed(2)} ${next.x.toFixed(2)} ${next.y.toFixed(2)}`,
    )
  }

  return commands.join(" ")
}

/** The same curve, closed to the baseline, so it can be filled. */
export function areaPath(points: readonly Plotted[], baseline = 100): string {
  if (points.length === 0) {
    return ""
  }

  const line = smoothPath(points)
  const first = points[0]
  const last = points[points.length - 1]

  return `${line} L${last.x.toFixed(2)} ${baseline} L${first.x.toFixed(2)} ${baseline} Z`
}

/** One bar: where it starts, how wide it is, and how tall. */
export interface BarRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Bars across a 0..100 box, with a gap that stays proportional.
 *
 * The bar at `highlight` is drawn at full height in the caller's emphasis colour;
 * every bar keeps its own true height, so a highlighted day is highlighted, not
 * exaggerated.
 */
export function barRects(
  values: readonly number[],
  max: number,
  gapRatio = 0.34,
  width = 100,
  height = 100,
): BarRect[] {
  if (values.length === 0) {
    return []
  }

  const slot = width / values.length
  const barWidth = slot * (1 - gapRatio)

  return values.map((value, index) => {
    const barHeight = (value / max) * height

    return {
      x: index * slot + (slot - barWidth) / 2,
      y: height - barHeight,
      width: barWidth,
      height: barHeight,
    }
  })
}

/**
 * A donut: two arcs on one ring, each with the fraction of the whole it stands
 * for, and a gap between them so two adjacent arcs never read as one.
 *
 * When both parts are zero there is no ring to draw, and the caller says so in
 * words instead.
 */
export interface DonutArc {
  /** The `stroke-dasharray` for the arc. */
  dash: string
  /** The `stroke-dashoffset`, so the second arc starts where the first ended. */
  offset: string
}

export function donutArcs(
  parts: readonly number[],
  radius: number,
  gapFraction = 0.012,
): DonutArc[] {
  const circumference = 2 * Math.PI * radius
  const total = parts.reduce((sum, part) => sum + Math.abs(part), 0)

  if (total <= 0) {
    return []
  }

  const gap = circumference * gapFraction
  let consumed = 0

  return parts.map((part) => {
    const share = Math.abs(part) / total
    const length = Math.max(0, share * circumference - gap)
    const arc = {
      dash: `${length.toFixed(2)} ${(circumference - length).toFixed(2)}`,
      offset: `${(-consumed).toFixed(2)}`,
    }

    consumed += share * circumference

    return arc
  })
}

/** A whole number as a percentage of a total, rounded, for a label. */
export function sharePercent(part: number, total: number): number {
  if (total <= 0) {
    return 0
  }

  return Math.round((Math.abs(part) / Math.abs(total)) * 100)
}
