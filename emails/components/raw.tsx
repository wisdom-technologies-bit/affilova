// Raw HTML, for the one thing JSX cannot express: an Outlook conditional comment.
//
// A bulletproof button needs `<!--[if mso]> ... <![endif]-->`, and a comment is
// not an element: React would either escape it or drop it. So the button's markup
// is built as a string here and inserted once. Everything in it is escaped by
// `escapeHtml` first, because the string bypasses React's own escaping.

/** Escape the five characters that matter in an HTML text or attribute context. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export interface RawHtmlProps {
  html: string
}

/**
 * A string of markup, inserted as markup.
 *
 * Only for markup this repository builds itself, from values it has escaped. No
 * user-supplied string is ever passed here directly.
 */
export function RawHtml({ html }: RawHtmlProps) {
  return <div dangerouslySetInnerHTML={{ __html: html }} />
}
