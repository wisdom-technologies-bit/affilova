import { SUBJECT_TITLE_MAX } from "@/emails/types"

// Subject lines and preheaders, and the two rules they all follow.
//
// A product title is a string a vendor typed. It can be 300 characters, it can
// contain a newline, and a newline in a subject is a broken header: the value is
// flattened first and then cut, so the subject a mail client receives is one line
// of at most SUBJECT_MAX characters.
//
// The cut happens on the assembled line, not on the title alone, because the
// prefix is ours and the budget is the subject's: "Your download is ready: " plus
// eighty characters of title is a subject a phone clips in the inbox list, which
// is the one place it is read. The same applies to a preheader at PREHEADER_MAX.
//
// Every subject and every preheader goes through these functions, so no template
// can assemble one by hand and quietly exceed the limit.

/** A subject a phone shows in full. */
export const SUBJECT_MAX = 60

/** A preheader a client shows beside the subject without cutting it. */
export const PREHEADER_MAX = 90

/** Runs of any whitespace, including the newlines a pasted title carries. */
const WHITESPACE_RUN = /\s+/g

/** One line: every run of whitespace becomes a space, and the ends are trimmed. */
export function oneLine(value: string): string {
  return value.replace(WHITESPACE_RUN, " ").trim()
}

/**
 * A line cut to `max` characters, ellipsis included.
 *
 * One character is spent on the ellipsis and any space it would have left behind
 * is trimmed, so a cut line never ends in " …".
 */
export function cutTo(value: string, max: number): string {
  const flat = oneLine(value)

  if (flat.length <= max) {
    return flat
  }

  return `${flat.slice(0, max - 1).trimEnd()}…`
}

/**
 * A user-supplied title, ready for a subject line: one line, at most 80
 * characters, with an ellipsis when something was cut.
 */
export function subjectTitle(value: string): string {
  return cutTo(value, SUBJECT_TITLE_MAX)
}

/** A subject line built from a fixed prefix and a user-supplied title. */
export function subjectWithTitle(prefix: string, title: string): string {
  return cutTo(`${prefix}${oneLine(title)}`, SUBJECT_MAX)
}

/**
 * A subject assembled from parts, cut to the limit.
 *
 * Used by the templates whose subject carries two facts (a period and a date, a
 * day and a count) and by the ones whose subject carries a label a person typed.
 */
export function subjectLine(...parts: string[]): string {
  return cutTo(parts.join(""), SUBJECT_MAX)
}

/** A preheader assembled from parts, cut to the limit. */
export function preheaderLine(...parts: string[]): string {
  return cutTo(parts.join(""), PREHEADER_MAX)
}
