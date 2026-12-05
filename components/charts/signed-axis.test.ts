import { describe, expect, it } from "vitest"

import { signedAxisTicks, slotPlot } from "@/components/affiliate/chart-geometry"

// The axis a signed chart reads against: the reconciliation difference.
//
// Zero has to be a labelled tick and it has to sit inside the plot, because the
// direction of a bar is the sign of its value. These tests are the arithmetic
// behind that, with no React in it.

describe("signedAxisTicks", () => {
  it("puts zero in the middle, with two steps either side", () => {
    const axis = signedAxisTicks(2500)

    expect(axis.top).toBeGreaterThanOrEqual(2500)
    expect(axis.bottom).toBe(-axis.top)
    expect(axis.ticks).toContain(0)
    expect(axis.ticks.length).toBe(5)
    expect(axis.ticks[0]).toBe(axis.bottom)
    expect(axis.ticks[axis.ticks.length - 1]).toBe(axis.top)
  })

  it("is symmetric, so a positive and a negative run of the same size draw the same bar", () => {
    const axis = signedAxisTicks(400000)

    expect(axis.ticks).toEqual([-axis.top, -axis.top / 2, 0, axis.top / 2, axis.top])
  })

  it("covers the largest value, whichever side it is on", () => {
    for (const value of [1, 9, 99, 1500, 123456, 9_999_999]) {
      const axis = signedAxisTicks(value)

      expect(axis.top).toBeGreaterThanOrEqual(value)
    }
  })

  it("still labels a zero difference, rather than an empty axis", () => {
    const axis = signedAxisTicks(0)

    expect(axis.ticks).toContain(0)
    expect(axis.top).toBeGreaterThan(0)
  })

  it("places a negative value below the zero line and a positive one above it", () => {
    const axis = signedAxisTicks(1000)
    const points = slotPlot([-1000, 0, 1000], axis.top, 100, 100, axis.bottom)

    expect(points[0].y).toBe(100)
    expect(points[1].y).toBe(50)
    expect(points[2].y).toBe(0)
  })

  it("places each value at the centre of its own slot", () => {
    const axis = signedAxisTicks(1000)
    const points = slotPlot([0, 0, 0, 0], axis.top, 100, 100, axis.bottom)

    expect(points.map((point) => point.x)).toEqual([12.5, 37.5, 62.5, 87.5])
  })
})
