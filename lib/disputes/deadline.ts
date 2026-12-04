// The evidence deadline on a dispute, as a state and as words.
//
// Pure and clock-injected: the caller passes "now", so a test can stand at a
// boundary and the screen, the email job and the queue all read the same
// function. Everything is computed in UTC; the words are written for a person
// reading in Lagos, which is UTC+1 all year.

/** A deadline closer than this is "due soon". */
export const DUE_SOON_HOURS = 48

export type DeadlineState = "no_deadline" | "open" | "due_soon" | "overdue"

export interface Deadline {
  state: DeadlineState
  /**
   * Whole hours from `now` to the deadline, negative once it has passed, and
   * null when there is no deadline. Whole hours, rounded down towards the
   * deadline for a future one and up away from it for a past one, so "in 2
   * hours" is never said of something 1 hour 59 minutes away.
   */
  hoursLeft: number | null
}

const HOUR_MS = 60 * 60 * 1000

/** Parse a value the database or Paystack gave us, or answer null. */
export function parseInstant(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) {
    return null
  }

  const date = value instanceof Date ? value : new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * The state of one dispute's deadline.
 *
 *   no_deadline  nothing recorded: the queue says so rather than guessing
 *   overdue      the deadline has been reached or passed
 *   due_soon     less than 48 hours left
 *   open         more than 48 hours left
 */
export function disputeDeadline(
  dueAt: string | Date | null | undefined,
  now: Date,
): Deadline {
  const due = parseInstant(dueAt)

  if (due === null) {
    return { state: "no_deadline", hoursLeft: null }
  }

  const difference = due.getTime() - now.getTime()

  if (difference <= 0) {
    return { state: "overdue", hoursLeft: Math.ceil(difference / HOUR_MS) }
  }

  const hoursLeft = Math.floor(difference / HOUR_MS)

  if (difference < DUE_SOON_HOURS * HOUR_MS) {
    return { state: "due_soon", hoursLeft }
  }

  return { state: "open", hoursLeft }
}

/** "2 days", "1 day", "5 hours", "1 hour": the unit a person would say. */
function span(value: number): string {
  const size = Math.abs(value)

  if (size >= 48) {
    const days = Math.floor(size / 24)

    return `${days} days`
  }

  if (size >= 24) {
    return "1 day"
  }

  if (size === 1) {
    return "1 hour"
  }

  return `${size} hours`
}

/**
 * The words on the deadline chip. Sentence case, no abbreviation, and the
 * number is the one a person would say out loud.
 */
export function deadlineWords(deadline: Deadline): string {
  if (deadline.state === "no_deadline" || deadline.hoursLeft === null) {
    return "No deadline set"
  }

  if (deadline.state === "overdue") {
    // A deadline that passed minutes ago is "overdue", not "overdue by 0 hours".
    if (deadline.hoursLeft === 0) {
      return "Overdue"
    }

    return `Overdue by ${span(deadline.hoursLeft)}`
  }

  if (deadline.hoursLeft === 0) {
    return "Due in under an hour"
  }

  return `Due in ${span(deadline.hoursLeft)}`
}

/** The tone the chip uses: a token name, never a colour value. */
export function deadlineTone(deadline: Deadline): "danger" | "warning" | "neutral" {
  if (deadline.state === "overdue") {
    return "danger"
  }

  if (deadline.state === "due_soon") {
    return "warning"
  }

  return "neutral"
}

/** Whether the hourly job has something to say about this state. */
export function isWorthWarning(deadline: Deadline): boolean {
  return deadline.state === "open" || deadline.state === "due_soon" || deadline.state === "overdue"
}

/** The state as it is written in an email de-duplication key. */
export function deadlineKey(deadline: Deadline): DeadlineState {
  return deadline.state
}
