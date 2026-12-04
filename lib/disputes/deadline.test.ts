import { describe, expect, it } from "vitest"

import {
  DUE_SOON_HOURS,
  deadlineTone,
  deadlineWords,
  disputeDeadline,
  isWorthWarning,
} from "./deadline"

// The boundary is the whole point of this file: 48 hours exactly is not "due
// soon", and the deadline itself is already overdue.

const NOW = new Date("2026-12-04T12:00:00.000Z")

function hoursFromNow(hours: number): Date {
  return new Date(NOW.getTime() + hours * 60 * 60 * 1000)
}

describe("disputeDeadline", () => {
  it("says no deadline when there is none, and never invents hours", () => {
    expect(disputeDeadline(null, NOW)).toEqual({ state: "no_deadline", hoursLeft: null })
    expect(disputeDeadline(undefined, NOW)).toEqual({ state: "no_deadline", hoursLeft: null })
    expect(disputeDeadline("", NOW)).toEqual({ state: "no_deadline", hoursLeft: null })
    expect(disputeDeadline("not a date", NOW)).toEqual({ state: "no_deadline", hoursLeft: null })
  })

  it("accepts the string the database and Paystack send", () => {
    const deadline = disputeDeadline("2026-12-06T12:00:00.000Z", NOW)

    expect(deadline).toEqual({ state: "open", hoursLeft: 48 })
  })

  it("is open at exactly 48 hours, and due soon one second inside it", () => {
    expect(disputeDeadline(hoursFromNow(DUE_SOON_HOURS), NOW).state).toBe("open")
    expect(disputeDeadline(new Date(hoursFromNow(48).getTime() - 1000), NOW).state).toBe("due_soon")
  })

  it("is due soon at 47 hours 59 minutes and at one minute", () => {
    expect(disputeDeadline(hoursFromNow(47.99), NOW)).toEqual({ state: "due_soon", hoursLeft: 47 })
    expect(disputeDeadline(new Date(NOW.getTime() + 60_000), NOW)).toEqual({
      state: "due_soon",
      hoursLeft: 0,
    })
  })

  it("is overdue at the deadline itself, not one second later", () => {
    expect(disputeDeadline(NOW, NOW).state).toBe("overdue")
    expect(disputeDeadline(new Date(NOW.getTime() - 1000), NOW).state).toBe("overdue")
  })

  it("counts hours left downwards and hours past upwards", () => {
    expect(disputeDeadline(hoursFromNow(100), NOW).hoursLeft).toBe(100)
    expect(disputeDeadline(new Date(NOW.getTime() + 100.9 * 3_600_000), NOW).hoursLeft).toBe(100)
    expect(disputeDeadline(hoursFromNow(-25), NOW).hoursLeft).toBe(-25)
    // 24 hours and one minute ago is 25 hours "overdue by" only once a full
    // hour has passed, so the chip never overstates the lateness.
    expect(disputeDeadline(new Date(NOW.getTime() - 24.01 * 3_600_000), NOW).hoursLeft).toBe(-24)
  })

  it("reads a date in the past as overdue whatever the timezone offset", () => {
    expect(disputeDeadline("2026-12-03T23:00:00.000+01:00", NOW).state).toBe("overdue")
    expect(disputeDeadline("2026-12-05T09:00:00.000+01:00", NOW).state).toBe("due_soon")
  })
})

describe("deadlineWords", () => {
  it("writes the chip in sentence case with a number a person would say", () => {
    expect(deadlineWords(disputeDeadline(null, NOW))).toBe("No deadline set")
    expect(deadlineWords(disputeDeadline(hoursFromNow(72), NOW))).toBe("Due in 3 days")
    expect(deadlineWords(disputeDeadline(hoursFromNow(48), NOW))).toBe("Due in 2 days")
    expect(deadlineWords(disputeDeadline(hoursFromNow(36), NOW))).toBe("Due in 1 day")
    expect(deadlineWords(disputeDeadline(hoursFromNow(5), NOW))).toBe("Due in 5 hours")
    expect(deadlineWords(disputeDeadline(hoursFromNow(1), NOW))).toBe("Due in 1 hour")
    expect(deadlineWords(disputeDeadline(new Date(NOW.getTime() + 60_000), NOW))).toBe(
      "Due in under an hour",
    )
  })

  it("writes overdue in days and hours, and never by zero hours", () => {
    expect(deadlineWords(disputeDeadline(NOW, NOW))).toBe("Overdue")
    expect(deadlineWords(disputeDeadline(hoursFromNow(-1), NOW))).toBe("Overdue by 1 hour")
    expect(deadlineWords(disputeDeadline(hoursFromNow(-24), NOW))).toBe("Overdue by 1 day")
    expect(deadlineWords(disputeDeadline(hoursFromNow(-26), NOW))).toBe("Overdue by 1 day")
    expect(deadlineWords(disputeDeadline(hoursFromNow(-48), NOW))).toBe("Overdue by 2 days")
  })

  it("never says a day when the span is under one", () => {
    expect(deadlineWords(disputeDeadline(hoursFromNow(23), NOW))).toBe("Due in 23 hours")
  })
})

describe("deadlineTone and the job's filter", () => {
  it("uses danger for overdue, warning for due soon and neutral otherwise", () => {
    expect(deadlineTone(disputeDeadline(hoursFromNow(-1), NOW))).toBe("danger")
    expect(deadlineTone(disputeDeadline(hoursFromNow(2), NOW))).toBe("warning")
    expect(deadlineTone(disputeDeadline(hoursFromNow(200), NOW))).toBe("neutral")
    expect(deadlineTone(disputeDeadline(null, NOW))).toBe("neutral")
  })

  it("warns for every state except no deadline", () => {
    expect(isWorthWarning(disputeDeadline(null, NOW))).toBe(false)
    expect(isWorthWarning(disputeDeadline(hoursFromNow(-1), NOW))).toBe(true)
    expect(isWorthWarning(disputeDeadline(hoursFromNow(2), NOW))).toBe(true)
    expect(isWorthWarning(disputeDeadline(hoursFromNow(200), NOW))).toBe(true)
  })
})
