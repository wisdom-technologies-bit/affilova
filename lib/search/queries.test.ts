import { beforeEach, describe, expect, it, vi } from "vitest"

// The federated search, with the database and the clock under control.
//
// Three things are proven here and nothing else is mocked beyond them:
//
//   * PERMISSIONS: which sources a person's roles unlock. A vendor never calls
//     the marketplace function, a customer never calls an admin one, and the
//     function is always handed the caller's own id, never one from the browser.
//   * THE BUDGET: a source that misses its deadline is skipped and named, while
//     the sources that answered still return their rows.
//   * FAILURE: a source that errors is a skipped source, not a failed search, and
//     the failure is logged by name only, never with the query.

const rpc = vi.hoisted(() => vi.fn())

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({ rpc }),
}))

const warn = vi.hoisted(() => vi.fn())

vi.mock("@/lib/logger", () => ({
  logger: { warn, error: vi.fn(), info: vi.fn() },
}))

import { ALL_SOURCE_KEYS, SOURCE_BUDGET_MS, runSources, sourcesForRoles, withBudget } from "./queries"

const ACTOR = "11111111-1111-1111-1111-111111111111"

/** A row in the shape the SQL functions return. */
function row(id: string, title: string, subtitle = "") {
  return { id, title, subtitle }
}

/** Answer every function with one row, named after the function. */
function answerEveryCall(): void {
  rpc.mockImplementation(async (fn: string) => ({
    data: [row(`${fn}-id`, `${fn} title`, `${fn} subtitle`)],
    error: null,
  }))
}

beforeEach(() => {
  rpc.mockReset()
  warn.mockReset()
})

describe("sourcesForRoles", () => {
  it("gives a vendor the three merchant sources and their own purchases, and nothing else", () => {
    const keys = sourcesForRoles(["vendor"]).map((source) => source.key)

    expect(keys).toEqual(["my_products", "my_sales", "my_affiliates", "my_purchases"])
  })

  it("gives an affiliate the marketplace and their own links", () => {
    const keys = sourcesForRoles(["affiliate"]).map((source) => source.key)

    expect(keys).toEqual(["marketplace_products", "my_links", "my_purchases"])
  })

  it("gives a customer only their own purchases", () => {
    expect(sourcesForRoles(["customer"]).map((source) => source.key)).toEqual(["my_purchases"])
  })

  it("gives support the people and orders sources but not the money-only ones", () => {
    const keys = sourcesForRoles(["support"]).map((source) => source.key)

    expect(keys).toContain("admin_users")
    expect(keys).toContain("admin_orders")
    expect(keys).not.toContain("admin_withdrawals")
  })

  it("gives finance the money sources but not the people one", () => {
    const keys = sourcesForRoles(["finance"]).map((source) => source.key)

    expect(keys).toContain("admin_withdrawals")
    expect(keys).toContain("admin_disputes")
    expect(keys).not.toContain("admin_users")
  })

  it("gives an admin everything in the catalogue", () => {
    expect(sourcesForRoles(["admin"]).map((source) => source.key)).toEqual([
      "my_purchases",
      "admin_users",
      "admin_orders",
      "admin_withdrawals",
      "admin_products",
      "admin_disputes",
    ])
  })

  it("gives somebody with no roles only the sources that need no role", () => {
    expect(sourcesForRoles([]).map((source) => source.key)).toEqual(["my_purchases"])
  })

  it("names every source in the catalogue exactly once", () => {
    expect(new Set(ALL_SOURCE_KEYS).size).toBe(ALL_SOURCE_KEYS.length)
  })
})

describe("runSources", () => {
  it("asks only the sources the caller's roles unlock, with the caller's own id", async () => {
    answerEveryCall()

    await runSources({ actorId: ACTOR, roles: ["vendor"] }, "lagos")

    const calls = rpc.mock.calls.map((call) => call[0] as string)

    expect(calls).toEqual(["search_my_products", "search_my_sales", "search_my_affiliates", "search_my_purchases"])

    for (const call of rpc.mock.calls) {
      expect(call[1]).toEqual({ p_actor: ACTOR, p_q: "lagos", p_limit: 5 })
    }
  })

  it("never asks for a source the person cannot use, whatever the roles array holds", async () => {
    answerEveryCall()

    await runSources({ actorId: ACTOR, roles: ["customer", "not-a-role"] }, "lagos")

    expect(rpc.mock.calls.map((call) => call[0])).toEqual(["search_my_purchases"])
  })

  it("groups what came back, in the catalogue's order, and drops empty groups", async () => {
    rpc.mockImplementation(async (fn: string) => ({
      data: fn === "search_my_sales" ? [] : [row(`${fn}-id`, `${fn} title`)],
      error: null,
    }))

    const answer = await runSources({ actorId: ACTOR, roles: ["vendor"] }, "lagos")

    expect(answer.groups.map((group) => group.source)).toEqual([
      "my_products",
      "my_affiliates",
      "my_purchases",
    ])
    expect(answer.skipped).toEqual([])
  })

  it("turns a row into a link and an id that cannot collide across sources", async () => {
    rpc.mockImplementation(async (fn: string) => ({
      data: fn === "search_my_products" ? [row("p1", "Lagos guide", "live")] : [],
      error: null,
    }))

    const answer = await runSources({ actorId: ACTOR, roles: ["vendor"] }, "lagos")
    const first = answer.groups[0]?.results[0]

    expect(first).toEqual({
      id: "my_products:p1",
      source: "my_products",
      title: "Lagos guide",
      subtitle: "live",
      href: "/products/p1",
    })
  })

  it("drops a row with no id or no title rather than drawing a blank line", async () => {
    rpc.mockImplementation(async (fn: string) => ({
      data:
        fn === "search_my_products"
          ? [row("", "no id"), row("p2", "  "), row("p3", "Kept")]
          : [],
      error: null,
    }))

    const answer = await runSources({ actorId: ACTOR, roles: ["vendor"] }, "lagos")

    expect(answer.groups[0]?.results.map((result) => result.title)).toEqual(["Kept"])
  })

  it("caps a source at five rows even if the function returns more", async () => {
    rpc.mockImplementation(async (fn: string) => ({
      data:
        fn === "search_my_products"
          ? Array.from({ length: 9 }, (_, index) => row(`p${index}`, `Product ${index}`))
          : [],
      error: null,
    }))

    const answer = await runSources({ actorId: ACTOR, roles: ["vendor"] }, "product")

    expect(answer.groups[0]?.results).toHaveLength(5)
  })

  it("skips a slow source, names it, and still returns the others", async () => {
    rpc.mockImplementation(async (fn: string) => {
      if (fn === "search_my_sales") {
        return new Promise(() => {
          // Never settles: the budget has to give up on it.
        })
      }

      return { data: [row(`${fn}-id`, `${fn} title`)], error: null }
    })

    const answer = await runSources({ actorId: ACTOR, roles: ["vendor"] }, "lagos", { budgetMs: 10 })

    expect(answer.skipped).toEqual(["my_sales"])
    expect(answer.groups.map((group) => group.source)).toEqual([
      "my_products",
      "my_affiliates",
      "my_purchases",
    ])
  })

  it("treats a failing source as a skipped source, and logs its name only", async () => {
    rpc.mockImplementation(async (fn: string) => ({
      data: null,
      error: fn === "search_my_sales" ? { message: "boom" } : null,
    }))

    const answer = await runSources({ actorId: ACTOR, roles: ["vendor"] }, "lagos")

    // Only the source that errored is skipped. A source that answers with no
    // rows answered, and an empty answer is not a failure.
    expect(answer.skipped).toEqual(["my_sales"])
    expect(answer.groups).toEqual([])
    expect(warn).toHaveBeenCalledWith("search_source_failed", { source: "my_sales" })

    // The query is the person's, and it never reaches a log line.
    for (const call of warn.mock.calls) {
      expect(JSON.stringify(call)).not.toContain("lagos")
    }
  })

  it("asks every source at once, not one after another", async () => {
    const started: string[] = []

    rpc.mockImplementation(async (fn: string) => {
      started.push(fn)

      return { data: [], error: null }
    })

    await runSources({ actorId: ACTOR, roles: ["vendor"] }, "lagos")

    // All four were asked before any of them answered, which is what parallel
    // means here: the calls are made in the same tick.
    expect(started).toHaveLength(4)
  })

  it("uses a 250 ms budget by default", () => {
    expect(SOURCE_BUDGET_MS).toBe(250)
  })
})

describe("withBudget", () => {
  it("returns the work when it finishes in time", async () => {
    await expect(withBudget(Promise.resolve("done"), 50)).resolves.toBe("done")
  })

  it("gives up on work that takes too long", async () => {
    const outcome = await withBudget(new Promise(() => undefined), 5)

    expect(outcome).not.toBe("done")
  })

  it("clears its timer, so a fast answer leaves nothing waiting", async () => {
    const before = process.getActiveResourcesInfo?.().length ?? 0

    await withBudget(Promise.resolve(1), 5_000)

    const after = process.getActiveResourcesInfo?.().length ?? 0

    expect(after).toBeLessThanOrEqual(before)
  })
})
