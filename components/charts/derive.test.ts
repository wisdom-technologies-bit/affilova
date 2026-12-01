import { describe, expect, it } from "vitest"

import {
  compactNaira,
  countWithNoun,
  dayOfWeekTotals,
  funnelSteps,
  lagosWeekday,
  monotonePath,
  peakIndex,
  sparklineGeometry,
  SPARKLINE_MIN_POINTS,
  stackedShareSegments,
  tintStep,
  weekdayPeak,
} from "./derive"

// The arithmetic behind the chart kit, table-tested.
//
// Every derived number on the two overviews is one of these functions, so this
// file is where the honesty of the richer charts is actually held: a compact
// figure rounds by a stated rule, a day-of-week total adds up to the series, a
// funnel step is a division of two returned values, and a stacked bar's
// percentages sum to exactly 100.

describe("compactNaira", () => {
  it.each([
    [0, "₦0"],
    [49, "₦0"],
    [50, "₦1"],
    [94_000, "₦940"],
    [94_099, "₦941"],
    [100_000, "₦1k"],
    [158_670_00, "₦158.7k"],
    [1_234_500_00, "₦1.2m"],
    [200_000_000, "₦2m"],
    [9_876_543_210_00, "₦9.9b"],
  ])("writes %i kobo as %s", (kobo, expected) => {
    expect(compactNaira(kobo)).toBe(expected)
  })

  it("keeps the sign in front of the symbol, as formatNaira does", () => {
    expect(compactNaira(-158_670_00)).toBe("-₦158.7k")
    expect(compactNaira(-940_00)).toBe("-₦940")
  })

  it("refuses a float, because a float here is a bug upstream", () => {
    expect(() => compactNaira(1.5)).toThrow(TypeError)
  })

  it("is never wider than the hole in a ring: at most eight characters", () => {
    for (const kobo of [0, 158_670_00, 987_654_321_00, 9_876_543_210_00]) {
      expect(compactNaira(kobo).length).toBeLessThanOrEqual(8)
    }
  })
})

describe("lagosWeekday", () => {
  it.each([
    ["2026-11-16", 1],
    ["2026-11-17", 2],
    ["2026-11-20", 5],
    ["2026-11-21", 6],
    ["2026-11-22", 7],
    // A day that is already Monday in Lagos at 00:30 is still Sunday in UTC.
    ["2026-11-23", 1],
  ])("reads %s as weekday %i", (day, expected) => {
    expect(lagosWeekday(day)).toBe(expected)
  })

  it("refuses a string that is not a calendar day", () => {
    expect(() => lagosWeekday("2026-02-31")).toThrow(/not a Lagos day/)
    expect(() => lagosWeekday("16 Nov 2026")).toThrow(/not a Lagos day/)
  })
})

describe("dayOfWeekTotals", () => {
  const SERIES = [
    { day: "2026-11-14", clicks: 132 }, // Saturday
    { day: "2026-11-15", clicks: 176 }, // Sunday
    { day: "2026-11-16", clicks: 148 }, // Monday
    { day: "2026-11-17", clicks: 210 }, // Tuesday
    { day: "2026-11-18", clicks: 190 }, // Wednesday
    { day: "2026-11-19", clicks: 236 }, // Thursday
    { day: "2026-11-20", clicks: 192 }, // Friday
  ]

  it("sums each weekday from the days that fell on it", () => {
    const totals = dayOfWeekTotals(SERIES, (point) => point.clicks)

    expect(totals.map((entry) => entry.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(totals.map((entry) => entry.total)).toEqual([148, 210, 190, 236, 192, 132, 176])
    expect(totals.map((entry) => entry.short)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ])
  })

  it("adds up to the series total, so no day is lost or counted twice", () => {
    const totals = dayOfWeekTotals(SERIES, (point) => point.clicks)
    const summed = totals.reduce((sum, entry) => sum + entry.total, 0)

    expect(summed).toBe(SERIES.reduce((sum, point) => sum + point.clicks, 0))
  })

  it("adds the days of a longer range onto the same seven cells", () => {
    const twoWeeks = [
      ...SERIES,
      { day: "2026-11-21", clicks: 10 }, // Saturday again
      { day: "2026-11-22", clicks: 20 }, // Sunday again
    ]
    const totals = dayOfWeekTotals(twoWeeks, (point) => point.clicks)

    expect(totals[5]).toMatchObject({ label: "Saturday", total: 142, days: 2 })
    expect(totals[6]).toMatchObject({ label: "Sunday", total: 196, days: 2 })
    expect(totals[0].days).toBe(1)
  })

  it("keeps a zero for a weekday the range never touched", () => {
    const totals = dayOfWeekTotals([{ day: "2026-11-16", clicks: 5 }], (point) => point.clicks)

    expect(totals[0]).toMatchObject({ total: 5, days: 1 })
    expect(totals[6]).toMatchObject({ total: 0, days: 0 })
  })

  it("gives a tint step that follows the value, and its own step for zero", () => {
    const totals = dayOfWeekTotals(SERIES, (point) => point.clicks)
    const peak = weekdayPeak(totals)

    expect(peak).toBe(236)
    expect(tintStep(236, peak)).toBe(4)
    expect(tintStep(190, peak)).toBe(3)
    expect(tintStep(132, peak)).toBe(2)
    expect(tintStep(0, peak)).toBe(0)
    expect(weekdayPeak([])).toBe(1)
  })
})

describe("funnelSteps", () => {
  it("writes each step as a share of the first, and the note between them", () => {
    const steps = funnelSteps([
      { label: "Clicks", value: 1_284 },
      { label: "Unique clicks", value: 906, noun: "unique visitors" },
      { label: "Orders", value: 41, noun: "paid orders" },
    ])

    expect(steps[0]).toMatchObject({ label: "Clicks", ofFirst: 1, note: null })
    expect(steps[1].ofFirst).toBeCloseTo(906 / 1_284, 6)
    expect(steps[1].note).toBe("71% of clicks were unique visitors")
    expect(steps[2].note).toBe("5% of unique visitors were paid orders")
  })

  it("never lets a bar exceed the shared scale", () => {
    const steps = funnelSteps([
      { label: "Clicks", value: 10 },
      { label: "Orders", value: 40 },
    ])

    expect(steps[1].ofFirst).toBe(1)
  })

  it("has no funnel and no division by zero when the first step is zero", () => {
    const steps = funnelSteps([
      { label: "Clicks", value: 0 },
      { label: "Orders", value: 0 },
    ])

    expect(steps.map((step) => step.ofFirst)).toEqual([0, 0])
    expect(steps[1].note).toBe("0% of clicks were orders")
  })
})

describe("stackedShareSegments", () => {
  it("splits a total into segments whose percentages sum to exactly 100", () => {
    const segments = stackedShareSegments([
      { label: "Platform fee", amountKobo: 1_845_000 },
      { label: "Affiliate share", amountKobo: 738_000 },
      { label: "Refunds", amountKobo: 900_000 },
      { label: "Your earnings", amountKobo: 14_967_000 },
    ])

    expect(segments.reduce((sum, segment) => sum + segment.percent, 0)).toBe(100)
    expect(segments.map((segment) => segment.percent)).toEqual([10, 4, 5, 81])
  })

  it("keeps the amounts untouched, so they still sum to the total", () => {
    const parts = [
      { label: "A", amountKobo: 1 },
      { label: "B", amountKobo: 1 },
      { label: "C", amountKobo: 1 },
    ]
    const segments = stackedShareSegments(parts)

    expect(segments.reduce((sum, segment) => sum + segment.amountKobo, 0)).toBe(3)
    expect(segments.reduce((sum, segment) => sum + segment.percent, 0)).toBe(100)
  })

  it("hands the leftovers to the largest remainders first", () => {
    // Thirds: 33.33 each, floored to 33, one point left to the first segment.
    const segments = stackedShareSegments([
      { label: "A", amountKobo: 1 },
      { label: "B", amountKobo: 1 },
      { label: "C", amountKobo: 1 },
    ])

    expect(segments.map((segment) => segment.percent)).toEqual([34, 33, 33])
  })

  it("drops a segment with nothing in it, rather than drawing a slice of nothing", () => {
    const segments = stackedShareSegments([
      { label: "Platform fee", amountKobo: 0 },
      { label: "Your earnings", amountKobo: 500 },
    ])

    expect(segments.map((segment) => segment.label)).toEqual(["Your earnings"])
    expect(segments[0].percent).toBe(100)
  })

  it("returns nothing when the total is zero", () => {
    expect(stackedShareSegments([{ label: "A", amountKobo: 0 }])).toEqual([])
    expect(stackedShareSegments([])).toEqual([])
  })
})

describe("monotonePath", () => {
  it("draws a flat series as a flat line, with no ripple", () => {
    const path = monotonePath([
      { x: 0, y: 50 },
      { x: 25, y: 50 },
      { x: 50, y: 50 },
      { x: 75, y: 50 },
      { x: 100, y: 50 },
    ])

    // Every y coordinate, in the start command and in both control points of
    // every curve, stays on the same horizontal line.
    const ys = [...path.matchAll(/[MC](-?\d+\.\d+) (-?\d+\.\d+)/g)].map((match) =>
      Number(match[2]),
    )

    expect(ys.length).toBeGreaterThan(4)
    expect(new Set(ys.map((value) => value.toFixed(2)))).toEqual(new Set(["50.00"]))
  })

  it("never overshoots a peak: a day's value is the highest point of its curve", () => {
    const points = [
      { x: 0, y: 90 },
      { x: 50, y: 10 },
      { x: 100, y: 90 },
    ]
    const path = monotonePath(points)

    // The turning point gets a horizontal tangent, so no control point rises
    // above y=10 (the peak) between the two segments.
    const ys = [...path.matchAll(/C(\S+) (\S+) (\S+) (\S+) (\S+) (\S+)/g)].flatMap((match) => [
      Number(match[2]),
      Number(match[4]),
      Number(match[6]),
    ])

    expect(Math.min(...ys)).toBeGreaterThanOrEqual(10)
  })

  it("passes through every point it is given", () => {
    const path = monotonePath([
      { x: 0, y: 20 },
      { x: 33.33, y: 80 },
      { x: 100, y: 40 },
    ])

    expect(path.startsWith("M0.00 20.00")).toBe(true)
    expect(path).toContain("33.33 80.00")
    expect(path.endsWith("100.00 40.00")).toBe(true)
  })

  it("draws one point as a dot, and no points as nothing", () => {
    expect(monotonePath([{ x: 50, y: 50 }])).toBe("M50.00 50.00")
    expect(monotonePath([])).toBe("")
  })
})

describe("sparklineGeometry", () => {
  it("is hidden below three points, because two points are not a shape", () => {
    expect(SPARKLINE_MIN_POINTS).toBe(3)
    expect(sparklineGeometry([])).toBeNull()
    expect(sparklineGeometry([1])).toBeNull()
    expect(sparklineGeometry([1, 2])).toBeNull()
    expect(sparklineGeometry([1, 2, 3])).not.toBeNull()
  })

  it("puts the last day's dot where the line ends", () => {
    const geometry = sparklineGeometry([4, 8, 2, 10])

    expect(geometry).not.toBeNull()
    expect(geometry?.end.x).toBe(100)
    // The highest day sits on the top inset, the lowest on the bottom inset.
    expect(geometry?.end.y).toBe(4)
  })

  it("draws a flat series down the middle of its box", () => {
    const geometry = sparklineGeometry([5, 5, 5])

    expect(geometry?.end.y).toBe(50)
  })
})

describe("peakIndex and countWithNoun", () => {
  it("finds the busiest day, and the first of two equals", () => {
    expect(peakIndex([1, 9, 4])).toBe(1)
    expect(peakIndex([9, 9])).toBe(0)
    expect(peakIndex([])).toBe(0)
  })

  it("writes a count with the right noun", () => {
    expect(countWithNoun(9, "order")).toBe("9 orders")
    expect(countWithNoun(1, "order")).toBe("1 order")
    expect(countWithNoun(1_284, "click")).toBe("1,284 clicks")
  })
})
