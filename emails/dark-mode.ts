// Dark mode, unwrapped.
//
// Every message carries its dark colours in a `prefers-color-scheme` media block,
// which is right for a mail client and useless for a review: a frame on a page
// cannot ask the operating system anything, and a screenshot of it would always be
// the light version.
//
// So the block is read back out of the message and lifted to the top level: the
// same declarations, no media query. That is what the style guide's dark toggle
// shows and what the review screenshots are taken from, which is why they cannot
// disagree with the message: it is the message's own CSS, moved, not a second
// stylesheet.
//
// Pure string work, no DOM and no dependencies, so it runs on the server and in a
// test.

const DARK_QUERY = "@media (prefers-color-scheme: dark)"

/** The `<style>` element of a rendered message, or null when it has none. */
function styleElement(html: string): { start: number; end: number; css: string } | null {
  const open = /<style[^>]*>/i.exec(html)

  if (open === null) {
    return null
  }

  const start = open.index + open[0].length
  const close = html.indexOf("</style>", start)

  if (close === -1) {
    return null
  }

  return { start, end: close, css: html.slice(start, close) }
}

/** The index of the `}` that closes the `{` at `open`, counting nesting. */
function matchingBrace(css: string, open: number): number {
  let depth = 0

  for (let index = open; index < css.length; index += 1) {
    const character = css[index]

    if (character === "{") {
      depth += 1
    } else if (character === "}") {
      depth -= 1

      if (depth === 0) {
        return index
      }
    }
  }

  return -1
}

/**
 * The message with its dark-mode rules lifted out of the media query.
 *
 * Returns the input unchanged when there is no dark block, so a caller can run it
 * over anything.
 */
export function unwrapDarkModeCss(html: string): string {
  const element = styleElement(html)

  if (element === null) {
    return html
  }

  const at = element.css.indexOf(DARK_QUERY)

  if (at === -1) {
    return html
  }

  const open = element.css.indexOf("{", at)
  const close = open === -1 ? -1 : matchingBrace(element.css, open)

  if (open === -1 || close === -1) {
    return html
  }

  const body = element.css.slice(open + 1, close).trim()
  const rewritten = `${element.css.slice(0, at)}${body}${element.css.slice(close + 1)}`

  return `${html.slice(0, element.start)}${rewritten}${html.slice(element.end)}`
}

/** Whether a message carries dark-mode rules at all. */
export function hasDarkMode(html: string): boolean {
  return unwrapDarkModeCss(html) !== html
}
