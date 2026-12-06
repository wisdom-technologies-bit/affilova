import { describe, expect, it } from "vitest"

import { absoluteLagos, dayBucket, groupByDay, lagosDayOf, relativeTime } from "./time"

// The clock, as a table.
//
// Lagos is UTC+1 all year, so 2026-12-06T05:00:00Z is 06:00 on the sixth in Lagos
// and 2026-12-05T23:30:00Z is 00:30 on the sixth: two instants a person would call
// different days, and a relative label has to agree with them.

const NOW = new Date("2026-12-06T12:00:00.000Z")

describe("lagosDayOf", () => {
  it("answers the calendar day in Lagos, not UTC", () => {
    expect(lagosDayOf(NOW)).toBe("2026-12-06")
    // 23:30 UTC on the fifth is already the sixth in Lagos.
    expect(lagosDayOf(new Date("2026-12-05T23:30:00.000Z"))).toBe("2026-12-06")
    // 23:30 UTC on the sixth is the seventh in Lagos.
    expect(lagosDayOf(new Date("2026-12-06T23:30:00.000Z"))).toBe("2026-12-07")
  })
})

describe("relativeTime", () => {
  const cases: readonly [string, string, string][] = [
    ["now", "2026-12-06T12:00:00.000Z", "Just now"],
    ["a few seconds ago", "2026-12-06T11:59:30.000Z", "Just now"],
    ["one minute", "2026-12-06T11:59:00.000Z", "1 min ago"],
    ["six minutes", "2026-12-06T11:54:00.000Z", "6 min ago"],
    ["fifty nine minutes", "2026-12-06T11:01:00.000Z", "59 min ago"],
    ["one hour", "2026-12-06T11:00:00.000Z", "1 hr ago"],
    ["two hours", "2026-12-06T10:00:00.000Z", "2 hr ago"],
    ["eleven hours, same Lagos day", "2026-12-06T01:00:00.000Z", "11 hr ago"],
    ["yesterday", "2026-12-05T08:00:00.000Z", "Yesterday"],
    ["three days", "2026-12-03T08:00:00.000Z", "3 days ago"],
    ["six days", "2026-11-30T08:00:00.000Z", "6 days ago"],
    ["last month", "2026-11-02T08:00:00.000Z", "2 Nov"],
    ["last year", "2025-12-30T08:00:00.000Z", "30 Dec 2025"],
    ["a clock that disagrees", "2026-12-06T12:05:00.000Z", "Just now"],
  ]

  for (const [label, iso, expected] of cases) {
    it(`says "${expected}" for ${label}`, () => {
      expect(relativeTime(iso, NOW)).toBe(expected)
    })
  }

  it("says nothing at all for something that is not a date", () => {
    expect(relativeTime("not a date", NOW)).toBe("")
  })
})

describe("absoluteLagos", () => {
  it("writes the Lagos wall clock, to the minute", () => {
    expect(absoluteLagos("2026-12-06T05:03:00.000Z")).toBe("6 Dec 2026, 06:03")
    expect(absoluteLagos("2026-12-06T23:30:00.000Z")).toBe("7 Dec 2026, 00:30")
  })

  it("says nothing for something that is not a date", () => {
    expect(absoluteLagos("nope")).toBe("")
  })
})

describe("dayBucket", () => {
  it("puts today's rows under Today and everything else under Earlier", () => {
    expect(dayBucket("2026-12-06T01:00:00.000Z", NOW)).toBe("Today")
    // 22:00 UTC on the fifth is 23:00 on the fifth in Lagos, so it is Earlier.
    // 23:59 UTC on the fifth is already 00:59 on the sixth, so it is Today.
    expect(dayBucket("2026-12-05T22:00:00.000Z", NOW)).toBe("Earlier")
    expect(dayBucket("2026-12-05T23:59:00.000Z", NOW)).toBe("Today")
  })
})

describe("groupByDay", () => {
  it("keeps the rows in order and drops an empty group", () => {
    const rows = [
      { id: "a", createdAt: "2026-12-06T11:00:00.000Z" },
      { id: "b", createdAt: "2026-12-06T09:00:00.000Z" },
      { id: "c", createdAt: "2026-12-04T09:00:00.000Z" },
    ]

    expect(groupByDay(rows, NOW)).toEqual([
      { label: "Today", rows: [rows[0], rows[1]] },
      { label: "Earlier", rows: [rows[2]] },
    ])
  })

  it("returns one group when every row is from today", () => {
    const rows = [{ id: "a", createdAt: "2026-12-06T11:00:00.000Z" }]

    expect(groupByDay(rows, NOW).map((group) => group.label)).toEqual(["Today"])
  })

  it("returns nothing for no rows", () => {
    expect(groupByDay([], NOW)).toEqual([])
  })
})
