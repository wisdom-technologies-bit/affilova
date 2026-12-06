// Moving between the bell's rows with the arrow keys.
//
// A list of links inside a popover is not a listbox, so the browser's own Tab
// order is the contract. The arrows are an addition on top of it, and they wrap:
// ArrowDown on the last row goes to the first, which is what every command
// palette and menu in this product already does.
//
// The rule is a pure function of the current index, the number of rows and the
// key, so it is table-tested in focus.test.ts without a document.

export type ArrowKey = "ArrowDown" | "ArrowUp" | "Home" | "End"

export function isArrowKey(key: string): key is ArrowKey {
  return key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End"
}

/**
 * The index focus should move to, or null when there is nowhere to go.
 *
 * -1 means "nothing in the list has focus yet", which is the state right after
 * the panel opens: ArrowDown then goes to the first row and ArrowUp to the last.
 */
export function nextIndex(current: number, count: number, key: ArrowKey): number | null {
  if (count <= 0) {
    return null
  }

  if (key === "Home") {
    return 0
  }

  if (key === "End") {
    return count - 1
  }

  if (current < 0) {
    return key === "ArrowDown" ? 0 : count - 1
  }

  if (key === "ArrowDown") {
    return (current + 1) % count
  }

  return (current - 1 + count) % count
}
