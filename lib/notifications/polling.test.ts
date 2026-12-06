import { describe, expect, it } from "vitest"

import { MAX_BACKOFF_MS, POLL_INTERVAL_MS, pollDelay, shouldPoll } from "./polling"

// The bell's freshness rules, without a timer.
//
// The behaviour these prove is the behaviour the brief asks for: a hidden tab
// stops asking, an offline browser stops asking, and a failure slows the timer
// down instead of hammering a service that is already unhappy.

describe("shouldPoll", () => {
  it("polls only while somebody is looking at a connected tab", () => {
    expect(shouldPoll({ visible: true, online: true })).toBe(true)
    expect(shouldPoll({ visible: false, online: true })).toBe(false)
    expect(shouldPoll({ visible: true, online: false })).toBe(false)
    expect(shouldPoll({ visible: false, online: false })).toBe(false)
  })
})

describe("pollDelay", () => {
  it("waits a minute when nothing has gone wrong", () => {
    expect(pollDelay(0)).toBe(POLL_INTERVAL_MS)
    expect(POLL_INTERVAL_MS).toBe(60_000)
  })

  it("doubles after each failure, up to five minutes", () => {
    expect(pollDelay(1)).toBe(120_000)
    expect(pollDelay(2)).toBe(240_000)
    expect(pollDelay(3)).toBe(MAX_BACKOFF_MS)
    expect(pollDelay(4)).toBe(MAX_BACKOFF_MS)
    expect(pollDelay(40)).toBe(MAX_BACKOFF_MS)
  })

  it("treats nonsense as no failures at all", () => {
    expect(pollDelay(-1)).toBe(POLL_INTERVAL_MS)
    expect(pollDelay(Number.NaN)).toBe(POLL_INTERVAL_MS)
    expect(pollDelay(Number.POSITIVE_INFINITY)).toBe(POLL_INTERVAL_MS)
  })
})
