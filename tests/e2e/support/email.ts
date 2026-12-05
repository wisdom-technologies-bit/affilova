// Reading a code or a link out of a message the fake Brevo received.
//
// Two rules, both from the standing instructions:
//   * nothing here logs. A code and an access link are credentials for a short
//     while, and a test log is still a log.
//   * a helper returns the smallest thing the test needs: a six-digit code, or
//     a URL. It never returns the whole body, so a body cannot end up in an
//     assertion message by accident.

/** Six digits, as the step-up and order-access codes are. */
const SIX_DIGITS = /(?:^|[^0-9])([0-9]{6})(?:[^0-9]|$)/

/**
 * The first six-digit code in a message, or null.
 *
 * The html is preferred because that is what a person reads; the text part is
 * the fallback for a template that sends only text.
 */
export function extractSixDigitCode(message: { html: string; text: string }): string | null {
  for (const source of [message.html, message.text]) {
    // Tags are stripped first so a code split across two elements still reads as
    // one run of digits, and so an attribute like width="600" cannot match.
    const stripped = source.replace(/<[^>]*>/g, " ")
    const match = SIX_DIGITS.exec(stripped)

    if (match !== null && match[1] !== undefined) {
      return match[1]
    }
  }

  return null
}

/**
 * Every absolute link in a message whose path contains a fragment.
 *
 * Used to find the payout step-up page, the receipt, and the access link without
 * knowing the exact route a template uses.
 */
export function extractLinks(message: { html: string; text: string }, fragment: string): string[] {
  const found = new Set<string>()
  const hrefs = /href\s*=\s*"([^"]+)"/g
  let match = hrefs.exec(message.html)

  while (match !== null) {
    const href = match[1]

    if (href !== undefined && href.includes(fragment)) {
      found.add(decodeHtmlEntities(href))
    }

    match = hrefs.exec(message.html)
  }

  const bare = /https?:\/\/[^\s"'<>]+/g
  let bareMatch = bare.exec(message.text)

  while (bareMatch !== null) {
    const href = bareMatch[0]

    if (href !== undefined && href.includes(fragment)) {
      found.add(href)
    }

    bareMatch = bare.exec(message.text)
  }

  return [...found]
}

/** The first link containing a fragment, or null. */
export function extractLink(
  message: { html: string; text: string },
  fragment: string,
): string | null {
  return extractLinks(message, fragment)[0] ?? null
}

/** The handful of entities a template actually uses in an href. */
function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&#38;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}
