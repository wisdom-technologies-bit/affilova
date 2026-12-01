// The cursor behind an interactive chart, with no React in it.
//
// A chart that can be read with a pointer has to be readable with a keyboard
// too, and the keyboard part is the part that is easy to get subtly wrong: an
// arrow key at the end of the range should stay at the end, Home should land on
// the first day, and Escape should clear the reading rather than close the page.
//
// Keeping the arithmetic here means a unit test can assert every one of those
// without a browser, and the component is left with the parts that really are
// about rendering.

/** The keys the chart claims. Everything else is left to the browser. */
const CLAIMED = new Set(["ArrowLeft", "ArrowRight", "Home", "End", "Escape"])

/** True for a key the chart handles, so the caller knows to prevent the default. */
export function isChartKey(key: string): boolean {
  return CLAIMED.has(key)
}

/**
 * Where the cursor lands after a key press.
 *
 * `null` means "nothing is being read". From there, Right starts at the first
 * day and Left starts at the last one, which is the day a person is most likely
 * to want first. Every move is clamped: the cursor never wraps from the end back
 * to the beginning, because wrapping makes a chart of a week read as a loop.
 */
export function moveCursor(current: number | null, key: string, count: number): number | null {
  if (count <= 0) {
    return null
  }

  const last = count - 1

  switch (key) {
    case "ArrowRight":
      return current === null ? 0 : Math.min(current + 1, last)
    case "ArrowLeft":
      return current === null ? last : Math.max(current - 1, 0)
    case "Home":
      return 0
    case "End":
      return last
    case "Escape":
      return null
    default:
      return current
  }
}

/**
 * The day under a pointer, from the pointer's position inside the plot.
 *
 * The plot is divided into one slot per day, and a slot belongs to its day
 * wherever inside it the pointer is: that is what makes the crosshair snap
 * rather than follow the pointer pixel for pixel.
 */
export function indexAtPointer(
  clientX: number,
  box: { left: number; width: number },
  count: number,
): number | null {
  if (count <= 0 || box.width <= 0) {
    return null
  }

  const ratio = (clientX - box.left) / box.width
  const index = Math.floor(ratio * count)

  return Math.min(Math.max(index, 0), count - 1)
}

/**
 * The left edge of the tooltip, in a form CSS can clamp.
 *
 * The tooltip is centred on its day and then pulled back inside the plot, so it
 * never hangs off the edge of a 390px screen. `--tip-w` is the tooltip's own
 * width, declared on the tooltip in the component, so the two cannot disagree.
 */
export function tooltipLeft(percent: number): string {
  return `clamp(0px, calc(${percent.toFixed(4)}% - var(--tip-w) / 2), calc(100% - var(--tip-w)))`
}
