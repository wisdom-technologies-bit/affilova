// Where focus goes when a dialog closes.
//
// A dialog that closes and leaves focus nowhere is a keyboard trap in reverse: the
// person who opened it is dropped on <body>, and the next Tab starts again from the
// top of the page instead of from the button they pressed. Radix does the right
// thing when it has a DialogTrigger to return to, and this product has no
// DialogTrigger anywhere: every dialog is opened from a plain button that sets
// state, so Radix's modal close handler finds no trigger, cancels the focus scope's
// own restore, and nothing takes focus.
//
// So the panel remembers what had focus when it opened and puts focus back there
// when it closes. Two rules make that safe:
//
//   * Only an element that is still in the document is used. A row's action menu
//     can be unmounted by the action the dialog performed (an archived link, a
//     deleted row), and focusing a detached node does nothing at all.
//   * When the opener is gone, focus goes to the page's main landmark rather than
//     to <body>. A landmark takes focus only with a tabindex, so one is added for
//     the moment it holds focus; it is the standard way to move focus to a region
//     without putting a control there.
//
// The document is a parameter rather than a global. That is what lets the rule be
// tested without a browser, and it is why this module imports nothing.

/** The parts of a document this module needs, so a test can supply its own. */
export interface FocusDocument {
  readonly activeElement: Element | null
  contains(other: Node | null): boolean
  querySelector(selectors: string): Element | null
}

/** The page's main landmark, by element or by role. */
export const MAIN_LANDMARK = "main, [role='main']"

/** The attribute added to a landmark so it can hold focus, and removed after. */
export const FOCUS_TABINDEX = "tabindex"

/** Elements that are the page itself rather than a control on it. */
const NOT_AN_OPENER = new Set(["BODY", "HTML"])

function canTakeFocus(node: Element | null): node is HTMLElement {
  return node !== null && typeof (node as Partial<HTMLElement>).focus === "function"
}

/**
 * The element that had focus when a dialog opened, or null.
 *
 * Null means "there is nothing to go back to": nothing was focused, or the page
 * itself was. Returning the body here would reproduce the defect, so it is refused
 * at the point of remembering rather than at the point of returning.
 */
export function rememberOpener(doc: FocusDocument): HTMLElement | null {
  const active = doc.activeElement

  if (!canTakeFocus(active) || NOT_AN_OPENER.has(active.tagName)) {
    return null
  }

  return active
}

/**
 * Put focus back on the opener, or on the main landmark when the opener has gone.
 *
 * Returns the element that now holds focus, or null when the document offers
 * neither an opener in the document nor a main landmark. It never throws: a
 * closing dialog is not a place to raise.
 */
export function returnFocusTo(opener: Element | null, doc: FocusDocument): HTMLElement | null {
  if (canTakeFocus(opener) && doc.contains(opener)) {
    opener.focus()

    return opener
  }

  const main = doc.querySelector(MAIN_LANDMARK)

  if (!canTakeFocus(main)) {
    return null
  }

  // A landmark is not focusable on its own. The tabindex is set for the moment it
  // holds focus and removed as soon as the person moves on, so the region does not
  // join the tab order.
  const hadTabindex = main.getAttribute(FOCUS_TABINDEX) !== null

  if (!hadTabindex) {
    main.setAttribute(FOCUS_TABINDEX, "-1")
  }

  main.focus()

  if (!hadTabindex) {
    main.removeAttribute(FOCUS_TABINDEX)
  }

  return main
}
