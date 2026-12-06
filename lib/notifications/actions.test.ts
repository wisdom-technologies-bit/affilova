import { beforeEach, describe, expect, it, vi } from "vitest"

// The notification actions, at the boundary.
//
// The rule that matters most is the one a browser cannot break: the actor id
// comes from the session, and the input never carries one. These tests prove it
// by watching what reaches the query layer, and by calling the actions the way a
// hostile client would.

const state = vi.hoisted(() => ({
  user: null as { id: string; email: string | null } | null,
  roles: [] as string[],
  allowed: true,
  limitKeys: [] as string[],
  calls: [] as { name: string; actor: string; input?: unknown }[],
  marked: 0,
}))

vi.mock("@/lib/identity/session", () => ({
  getAuthUser: async () => state.user,
  getUserRoles: async () => state.roles,
}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: async (options: { key: string }) => {
    state.limitKeys.push(options.key)

    return { allowed: state.allowed, remaining: 1, resetAt: new Date("2026-12-06T12:00:00.000Z") }
  },
  rateLimitKey: (parts: readonly string[]) => `key:${parts.join("|")}`,
}))

vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

vi.mock("./queries", () => ({
  readNotificationSummary: async (actor: string) => {
    state.calls.push({ name: "summary", actor })

    return { unread: 2, latest: [] }
  },
  readNotificationList: async (actor: string, input: unknown) => {
    state.calls.push({ name: "list", actor, input })

    return { items: [], nextCursor: null, unread: 2 }
  },
  readUnreadCount: async (actor: string) => {
    state.calls.push({ name: "unread", actor })

    return 0
  },
  markRead: async (actor: string, input: unknown) => {
    state.calls.push({ name: "mark", actor, input })

    return state.marked
  },
  readNotificationPreferences: async (actor: string, roles: readonly string[]) => {
    state.calls.push({ name: "preferences", actor, input: roles })

    return [
      {
        kind: "vendor.sale",
        group: "Vendor",
        label: "A sale was made",
        description: "One of your products sold.",
        canDisable: true,
        mandatoryReason: null,
        inApp: true,
        email: true,
      },
      {
        kind: "affiliate.withdrawal_paid",
        group: "Affiliate",
        label: "A withdrawal was paid",
        description: "Money left your account.",
        canDisable: false,
        mandatoryReason: "It is about money, so it always arrives.",
        inApp: true,
        email: true,
      },
    ]
  },
  savePreference: async (actor: string, input: unknown) => {
    state.calls.push({ name: "save", actor, input })
  },
}))

import {
  getNotificationPreferencesAction,
  getNotificationSummaryAction,
  listNotificationsAction,
  markNotificationsReadAction,
  saveNotificationPreferenceAction,
} from "./actions"

beforeEach(() => {
  state.user = { id: "user-a", email: "a@example.com" }
  state.roles = ["vendor"]
  state.allowed = true
  state.limitKeys.length = 0
  state.calls.length = 0
  state.marked = 1
})

describe("authentication", () => {
  it("refuses every action with no session", async () => {
    state.user = null

    expect(await getNotificationSummaryAction()).toEqual({
      ok: false,
      error: "Sign in again to see your notifications.",
    })
    expect((await listNotificationsAction({})).ok).toBe(false)
    expect((await markNotificationsReadAction({ all: true })).ok).toBe(false)
    expect((await getNotificationPreferencesAction()).ok).toBe(false)
    expect(
      (
        await saveNotificationPreferenceAction({
          kind: "vendor.sale",
          inApp: false,
          email: false,
        })
      ).ok,
    ).toBe(false)
    expect(state.calls).toEqual([])
  })
})

describe("ownership", () => {
  it("always asks about the session's own rows, whatever the input says", async () => {
    // A stray owner id is not accepted at all: the schema is strict, so a client
    // cannot smuggle one in.
    expect(await listNotificationsAction({ limit: 10, userId: "user-b" })).toEqual({
      ok: false,
      error: "That request could not be read.",
    })

    // And the actor the query sees is the session's, never the input's.
    await listNotificationsAction({ limit: 10 })

    expect(state.calls.at(-1)).toMatchObject({ name: "list", actor: "user-a" })
    expect(state.calls.at(-1)?.input).toEqual({ cursor: null, limit: 10, unreadOnly: false })
  })

  it("marks only the session's own rows", async () => {
    const result = await markNotificationsReadAction({
      ids: ["11111111-1111-4111-8111-111111111111"],
    })

    expect(result).toEqual({ ok: true, data: { marked: 1, unread: 0 } })
    expect(state.calls.filter((call) => call.name === "mark")[0]?.actor).toBe("user-a")
  })

  it("refuses a mark with neither ids nor all", async () => {
    expect(await markNotificationsReadAction({})).toEqual({
      ok: false,
      error: "That request could not be read.",
    })
    expect(await markNotificationsReadAction({ ids: [] })).toEqual({
      ok: false,
      error: "That request could not be read.",
    })
  })

  it("refuses an id that is not a uuid", async () => {
    expect(await markNotificationsReadAction({ ids: ["../../etc/passwd"] })).toEqual({
      ok: false,
      error: "That request could not be read.",
    })
  })
})

describe("validation and limits", () => {
  it("refuses a limit outside the range", async () => {
    expect((await listNotificationsAction({ limit: 5000 })).ok).toBe(false)
    expect((await listNotificationsAction({ limit: 0 })).ok).toBe(false)
  })

  it("refuses a cursor that is not a string", async () => {
    expect((await listNotificationsAction({ cursor: 42 })).ok).toBe(false)
  })

  it("answers a plain message when the allowance is spent", async () => {
    state.allowed = false

    expect(await getNotificationSummaryAction()).toEqual({
      ok: false,
      error: "Too many requests. Try again in a moment.",
    })
    expect(state.calls).toEqual([])
  })

  it("keys the allowance per action and per user", async () => {
    await getNotificationSummaryAction()

    expect(state.limitKeys).toEqual(["key:notifications-summary|user-a"])
  })
})

describe("preferences", () => {
  it("offers only the kinds the caller's roles can receive", async () => {
    state.roles = ["vendor"]

    const result = await getNotificationPreferencesAction()

    expect(result.ok).toBe(true)
    expect(state.calls.at(-1)).toMatchObject({ name: "preferences", actor: "user-a" })
    expect(state.calls.at(-1)?.input).toEqual(["vendor"])
  })

  it("saves a switchable kind", async () => {
    const result = await saveNotificationPreferenceAction({
      kind: "vendor.sale",
      inApp: false,
      email: true,
    })

    expect(result.ok).toBe(true)
    expect(state.calls.at(-1)).toMatchObject({ name: "save", actor: "user-a" })
  })

  it("refuses to switch off a mandatory kind, before the database is asked", async () => {
    const result = await saveNotificationPreferenceAction({
      kind: "affiliate.withdrawal_paid",
      inApp: false,
      email: true,
    })

    expect(result).toEqual({ ok: false, error: "That notification cannot be turned off." })
    expect(state.calls.filter((call) => call.name === "save")).toEqual([])
  })

  it("refuses a kind outside the caller's roles", async () => {
    const result = await saveNotificationPreferenceAction({
      kind: "staff.withdrawal_pending",
      inApp: false,
      email: false,
    })

    expect(result).toEqual({ ok: false, error: "You do not have access to this." })
  })

  it("refuses a kind the catalogue does not know", async () => {
    const result = await saveNotificationPreferenceAction({
      kind: "vendor.salee",
      inApp: true,
      email: true,
    })

    expect(result).toEqual({ ok: false, error: "That request could not be read." })
  })
})
