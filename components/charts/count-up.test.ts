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

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(CountUp, { kobo: KOBO }))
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

    // The clock is faked rather than waited on. The component reads
    // performance.now() when the effect starts and compares it with the timestamp
    // the frame is handed, so a real clock makes the first frame's progress depend
    // on how long the machine took to reach it: on a slow run the animation is
    // already over and this test fails for no reason. Pinning both ends makes it
    // a statement about the arithmetic instead of about the machine.
    const clock = vi.spyOn(performance, "now").mockReturnValue(0)

    const callbacks: FrameRequestCallback[] = []
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback)

      return callbacks.length
    })

    await render()

    expect(callbacks.length).toBe(1)

    // The first frame of the count is a small number; the real figure is still
    // in the document, sized by the same box, so a screen reader and the layout
    // both keep it.
    // 300ms into the 600ms count: halfway, so the digits are still moving.
    clock.mockReturnValue(300)
    await act(async () => {
      callbacks.shift()?.(300)
    })

    expect(container.textContent).toContain(formatNaira(KOBO))
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull()

    // Run the clock past the 600ms and the digits settle on the real amount,
    // with the overlay removed.
    // Past the end: the digits settle on the real amount.
    clock.mockReturnValue(700)
    await act(async () => {
      callbacks.shift()?.(700)
    })

    expect(container.textContent).toBe(formatNaira(KOBO))
    expect(container.querySelector("[aria-hidden='true']")).toBeNull()
  })

  it("reads the media query directly, so the first effect cannot animate by mistake", () => {
    mockMatchMedia(true)
    expect(prefersReducedMotion()).toBe(true)

    mockMatchMedia(false)
    expect(prefersReducedMotion()).toBe(false)
  })
})
