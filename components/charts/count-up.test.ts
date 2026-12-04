// @vitest-environment jsdom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CountUp } from "./count-up"
import { prefersReducedMotion } from "@/hooks/use-reduced-motion"
import { formatNaira } from "@/lib/catalog/money"

// The one animation in the kit that runs in JavaScript, driven rather than
// described.
//
// The claim is narrow and testable: when the person has asked their system for
// less motion, the figure is the figure and no frame is ever scheduled. When
// motion is allowed, the digits move, the real amount stays in the markup for a
// screen reader, and the box is still sized by the final figure so nothing
// shifts.

const KOBO = 2_145_000

/** Every frame the component asked for, in the order it asked. */
const callbacks: FrameRequestCallback[] = []

/** The count's own duration, so a change to it is a change in one place. */
const DURATION_MS = 600

let container: HTMLDivElement
let root: Root

function mockMatchMedia(reduced: boolean): void {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: reduced && query.includes("reduce"),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

beforeEach(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  callbacks.length = 0
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
  vi.restoreAllMocks()
})

/**
 * The component's clock.
 *
 * The count reads `performance.now()` when the effect runs and compares it with
 * the timestamp the browser hands the frame callback. Left to the real clock the
 * two are unrelated numbers: the test renders at one instant and calls a frame
 * with a timestamp it typed, so the progress the component computes depends on
 * how long the machine took to get there. Pinning the clock makes the test about
 * the arithmetic rather than about the speed of the runner.
 */
let clock = 0

beforeEach(() => {
  clock = 0
  vi.spyOn(performance, "now").mockImplementation(() => clock)
})

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(CountUp, { kobo: KOBO }))
  })
}

/** Hand the component the next frame at a chosen time, and let React settle. */
async function frameAt(now: number): Promise<void> {
  clock = now

  await act(async () => {
    callbacks.shift()?.(now)
  })
}

describe("the feature card's count-up", () => {
  it("renders the real figure on the server, so a page with no script is not a zero", async () => {
    mockMatchMedia(true)
    await render()

    expect(container.textContent).toContain(formatNaira(KOBO))
    expect(container.textContent).not.toContain("₦0")
  })

  it("schedules no frame at all when motion is reduced", async () => {
    mockMatchMedia(true)
    const frame = vi.spyOn(window, "requestAnimationFrame")

    await render()

    expect(frame).not.toHaveBeenCalled()
    expect(container.querySelectorAll("[aria-hidden='true']")).toHaveLength(0)
  })

  it("counts up when motion is allowed, and leaves the real amount in the markup", async () => {
    mockMatchMedia(false)
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback)

      return callbacks.length
    })

    await render()

    expect(callbacks.length).toBe(1)

    // Halfway through the 600ms count the digits are the eased amount, and the
    // real figure is still in the document, sized by the same box, so a screen
    // reader and the layout both keep it.
    await frameAt(DURATION_MS / 2)

    expect(container.textContent).toContain(formatNaira(KOBO))
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull()

    // Past the end the digits settle on the real amount and the overlay is
    // removed, with no further frame scheduled.
    await frameAt(DURATION_MS + 1)

    expect(container.textContent).toBe(formatNaira(KOBO))
    expect(container.querySelector("[aria-hidden='true']")).toBeNull()
    expect(callbacks.length).toBe(0)
  })

  it("reads the media query directly, so the first effect cannot animate by mistake", () => {
    mockMatchMedia(true)
    expect(prefersReducedMotion()).toBe(true)

    mockMatchMedia(false)
    expect(prefersReducedMotion()).toBe(false)
  })
})
