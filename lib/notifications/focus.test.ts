import { describe, expect, it } from "vitest"

import { isArrowKey, nextIndex } from "./focus"

// Moving between the bell's rows with the arrow keys.
//
// The rules: the arrows wrap, Home and End jump to the ends, and an empty list
// answers nothing so a keypress cannot move focus into thin air.

describe("nextIndex", () => {
  it("moves down and wraps at the end", () => {
    expect(nextIndex(0, 3, "ArrowDown")).toBe(1)
    expect(nextIndex(1, 3, "ArrowDown")).toBe(2)
    expect(nextIndex(2, 3, "ArrowDown")).toBe(0)
  })

  it("moves up and wraps at the start", () => {
    expect(nextIndex(2, 3, "ArrowUp")).toBe(1)
    expect(nextIndex(0, 3, "ArrowUp")).toBe(2)
  })

  it("enters the list from nothing", () => {
    expect(nextIndex(-1, 3, "ArrowDown")).toBe(0)
    expect(nextIndex(-1, 3, "ArrowUp")).toBe(2)
  })

  it("jumps to the ends", () => {
    expect(nextIndex(1, 4, "Home")).toBe(0)
    expect(nextIndex(1, 4, "End")).toBe(3)
  })

  it("answers nothing when there is nothing to move to", () => {
    expect(nextIndex(-1, 0, "ArrowDown")).toBeNull()
    expect(nextIndex(0, 0, "Home")).toBeNull()
  })

  it("recognises the four keys it handles and no others", () => {
    expect(isArrowKey("ArrowDown")).toBe(true)
    expect(isArrowKey("End")).toBe(true)
    expect(isArrowKey("Tab")).toBe(false)
    expect(isArrowKey("Enter")).toBe(false)
    expect(isArrowKey("a")).toBe(false)
  })
})
