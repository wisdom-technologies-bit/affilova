import { describe, expect, it } from "vitest"

import {
  FOCUS_TABINDEX,
  MAIN_LANDMARK,
  rememberOpener,
  returnFocusTo,
  type FocusDocument,
} from "./focus-return"

// A document small enough to reason about, so the rule can be tested without a
// browser: the suite runs in the node environment and the project adds no
// dependency for a DOM.

interface FakeElement extends Element {
  readonly tagName: string
  focus(): void
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

/**
 * A document with a body, a main landmark and whatever is attached to it.
 *
 * Focusing an element makes it the active one, which is the browser's own rule
 * written out. Nothing here reaches for a global, and the caller can detach an
 * element the way a re-render would.
 */
function makeHarness(options: { main?: boolean } = {}) {
  const attached: FakeElement[] = []
  const state: { active: Element | null } = { active: null }

  function makeElement(tagName: string, attributes: Record<string, string> = {}) {
    const attrs = { ...attributes }
    const calls = { focus: 0 }

    const element = {
      tagName: tagName.toUpperCase(),
      focus() {
        calls.focus += 1
        state.active = element as unknown as Element
      },
      getAttribute(name: string) {
        return attrs[name] ?? null
      },
      setAttribute(name: string, value: string) {
        attrs[name] = value
      },
      removeAttribute(name: string) {
        delete attrs[name]
      },
    } as unknown as FakeElement

    attached.push(element)

    return { element, calls, attrs }
  }

  const body = makeElement("body")
  const main = makeElement("main")

  if (options.main === false) {
    attached.splice(attached.indexOf(main.element), 1)
  }

  const document: FocusDocument = {
    get activeElement() {
      return state.active
    },
    contains: (other) => other !== null && attached.includes(other as FakeElement),
    querySelector: (selectors) =>
      selectors === MAIN_LANDMARK && options.main !== false ? main.element : null,
  }

  return {
    document,
    body,
    main,
    /** A button that now has focus, as an opener does. */
    button() {
      const button = makeElement("button")
      state.active = button.element

      return button
    },
    /** Put focus somewhere else, or nowhere. */
    focusOn(element: Element | null) {
      state.active = element
    },
    /** Take an element out of the document, as a re-render would. */
    detach(element: Element) {
      const index = attached.indexOf(element as FakeElement)

      if (index >= 0) {
        attached.splice(index, 1)
      }
    },
  }
}

describe("remembering the opener", () => {
  it("remembers the button that had focus", () => {
    const harness = makeHarness()
    const button = harness.button()

    expect(rememberOpener(harness.document)).toBe(button.element)
  })

  it("refuses the body, because the body is the defect", () => {
    const harness = makeHarness()
    harness.focusOn(harness.body.element)

    expect(rememberOpener(harness.document)).toBeNull()
  })

  it("refuses the document element", () => {
    const harness = makeHarness()
    const html = { tagName: "HTML", focus: () => undefined } as unknown as Element
    harness.focusOn(html)

    expect(rememberOpener(harness.document)).toBeNull()
  })

  it("refuses nothing at all", () => {
    const harness = makeHarness()
    harness.focusOn(null)

    expect(rememberOpener(harness.document)).toBeNull()
  })

  it("refuses an element that cannot take focus", () => {
    const harness = makeHarness()
    harness.focusOn({ tagName: "SPAN" } as unknown as Element)

    expect(rememberOpener(harness.document)).toBeNull()
  })
})

describe("returning focus", () => {
  it("focuses the opener while it is still in the document", () => {
    const harness = makeHarness()
    const button = harness.button()

    expect(returnFocusTo(button.element, harness.document)).toBe(button.element)
    expect(button.calls.focus).toBe(1)
    expect(harness.document.activeElement).toBe(button.element)
  })

  it("falls back to the main landmark when the opener has been unmounted", () => {
    const harness = makeHarness()
    const button = harness.button()
    harness.detach(button.element)

    expect(returnFocusTo(button.element, harness.document)).toBe(harness.main.element)
    expect(harness.main.calls.focus).toBe(1)
    expect(harness.document.activeElement).toBe(harness.main.element)
  })

  it("gives the landmark a tabindex only while it holds focus", () => {
    const harness = makeHarness()

    returnFocusTo(null, harness.document)

    expect(harness.main.calls.focus).toBe(1)
    expect(harness.main.attrs[FOCUS_TABINDEX]).toBeUndefined()
  })

  it("keeps a tabindex the landmark already had", () => {
    const harness = makeHarness()
    harness.main.attrs[FOCUS_TABINDEX] = "0"

    returnFocusTo(null, harness.document)

    expect(harness.main.attrs[FOCUS_TABINDEX]).toBe("0")
  })

  it("returns null when there is neither an opener nor a landmark", () => {
    const harness = makeHarness({ main: false })

    expect(returnFocusTo(null, harness.document)).toBeNull()
  })

  it("prefers the opener over the landmark", () => {
    const harness = makeHarness()
    const button = harness.button()

    returnFocusTo(button.element, harness.document)

    expect(button.calls.focus).toBe(1)
    expect(harness.main.calls.focus).toBe(0)
  })

  it("returns focus to the opener of the dialog that is closing, not the last one opened", () => {
    const harness = makeHarness()
    const first = harness.button()
    const firstOpener = rememberOpener(harness.document)
    const second = harness.button()
    const secondOpener = rememberOpener(harness.document)

    returnFocusTo(secondOpener, harness.document)
    expect(second.calls.focus).toBe(1)

    returnFocusTo(firstOpener, harness.document)
    expect(first.calls.focus).toBe(1)
    expect(harness.document.activeElement).toBe(first.element)
  })
})
