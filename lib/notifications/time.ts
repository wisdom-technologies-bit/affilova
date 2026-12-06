// How a notification's moment is written.
//
// Two answers, for two readers:
//
//   * relativeTime is what the eye gets: "Just now", "6 min ago", "2 hr ago",
//     "Yesterday", "3 days ago", and then the date. It is short on purpose: the
//     row already carries a title and a line of body, and a long timestamp turns
//     three facts into a paragraph.
//   * absoluteLagos is what the `title` attribute and a screen reader get: the
//     exact instant on the clock the people using this product work to. Nigeria
//     is UTC+1 all year, but the offset is read from the runtime's own time zone
//     data rather than assumed, so a change in that rule cannot silently shift a
//     timestamp.
//
// Both are pure: they take a Date and return a string. Nothing reads the clock,
// so both are table-tested in time.test.ts.

const LAGOS = "Africa/Lagos"

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: LAGOS,
})

const dayWithYearFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: LAGOS,
})

const absoluteFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: LAGOS,
})

/** The Lagos calendar day of an instant, as "YYYY-MM-DD". */
export function lagosDayOf(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: LAGOS,
  }).format(instant)

  return parts
}

function parse(iso: string): Date | null {
  const date = new Date(iso)

  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * "Just now", "6 min ago", "2 hr ago", "Yesterday", "3 days ago", "6 Dec".
 *
 * A time in the future (a clock that disagrees with the server) reads "Just now"
 * rather than "in -2 minutes", because a timestamp is not worth an argument.
 */
export function relativeTime(iso: string, now: Date): string {
  const date = parse(iso)

  if (date === null) {
    return ""
  }

  const diff = now.getTime() - date.getTime()

  if (diff < MINUTE_MS) {
    return "Just now"
  }

  if (diff < HOUR_MS) {
    const minutes = Math.floor(diff / MINUTE_MS)

    return minutes === 1 ? "1 min ago" : `${minutes} min ago`
  }

  if (diff < DAY_MS) {
    const hours = Math.floor(diff / HOUR_MS)

    return hours === 1 ? "1 hr ago" : `${hours} hr ago`
  }

  // A calendar day, not 24 hours: a row at 23:00 yesterday is "Yesterday" at
  // 01:00 today, which is how a person reads it.
  const today = lagosDayOf(now)
  const thatDay = lagosDayOf(date)

  if (today === thatDay) {
    return `${Math.floor(diff / HOUR_MS)} hr ago`
  }

  const days = Math.round((Date.parse(today) - Date.parse(thatDay)) / DAY_MS)

  if (days === 1) {
    return "Yesterday"
  }

  if (days > 1 && days < 7) {
    return `${days} days ago`
  }

  return thatDay.slice(0, 4) === today.slice(0, 4)
    ? dayFormat.format(date)
    : dayWithYearFormat.format(date)
}

/** "6 Dec 2026, 14:03", on the Lagos clock. The `title` of every timestamp. */
export function absoluteLagos(iso: string): string {
  const date = parse(iso)

  return date === null ? "" : absoluteFormat.format(date)
}

/** Which heading a row belongs under: Today, or Earlier. */
export function dayBucket(iso: string, now: Date): "Today" | "Earlier" {
  const date = parse(iso)

  if (date === null) {
    return "Earlier"
  }

  return lagosDayOf(date) === lagosDayOf(now) ? "Today" : "Earlier"
}

/**
 * The rows under their two headings, in the order they arrived.
 *
 * A group with no rows is not returned, so the screen never draws an empty
 * "Earlier" heading under a list that is all from today. The rows are returned
 * unchanged, so the caller keeps its own type.
 */
export function groupByDay<T extends { createdAt: string }>(
  rows: readonly T[],
  now: Date,
): readonly { label: "Today" | "Earlier"; rows: readonly T[] }[] {
  const today: T[] = []
  const earlier: T[] = []

  for (const row of rows) {
    if (dayBucket(row.createdAt, now) === "Today") {
      today.push(row)
    } else {
      earlier.push(row)
    }
  }

  const groups: { label: "Today" | "Earlier"; rows: readonly T[] }[] = []

  if (today.length > 0) {
    groups.push({ label: "Today", rows: today })
  }

  if (earlier.length > 0) {
    groups.push({ label: "Earlier", rows: earlier })
  }

  return groups
}
