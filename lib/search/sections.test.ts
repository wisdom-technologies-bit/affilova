import { describe, expect, it } from "vitest"

import {
  buildSections,
  localCandidates,
  resultCandidates,
  resultCount,
  resultMessage,
  sectionForPath,
} from "./sections"
import type { SearchGroup } from "./types"

// What the palette shows, and in what order.
//
// buildSections is the join between the registry, the server's groups and the
// local history. These cases pin the rules that a person would notice: recent
// only when the box is empty, pages before actions, the server's groups in the
// server's order, and a dead recent row dropped rather than shown.

const NOW = Date.parse("2026-12-06T08:00:00.000Z")

const GROUPS: readonly SearchGroup[] = [
  {
    source: "my_products",
    label: "My products",
    results: [
      { id: "my_products:p1", source: "my_products", title: "Lagos guide", subtitle: "live", href: "/products/p1" },
      { id: "my_products:p2", source: "my_products", title: "Abuja guide", subtitle: "draft", href: "/products/p2" },
    ],
  },
  {
    source: "my_sales",
    label: "My sales",
    results: [
      { id: "my_sales:o1", source: "my_sales", title: "AF-1001", subtitle: "Lagos guide", href: "/sales" },
    ],
  },
]

function build(query: string, history: { id: string; count: number; lastUsed: number }[] = []) {
  return buildSections({
    app: "merchant",
    pathname: "/products",
    query,
    groups: query.trim() === "" ? [] : GROUPS,
    history,
    now: NOW,
  })
}

describe("sectionForPath", () => {
  it("names the section a route belongs to", () => {
    expect(sectionForPath("merchant", "/")).toBe("merchant:overview")
    expect(sectionForPath("merchant", "/products")).toBe("merchant:products")
    expect(sectionForPath("merchant", "/products/abc")).toBe("merchant:products")
  })

  it("reads the visible path and the internal one the same way", () => {
    expect(sectionForPath("merchant", "/hosts/merchant/products")).toBe("merchant:products")
    expect(sectionForPath("admin", "/hosts/admin/transactions?tab=disputes")).toBe("admin:transactions")
  })
})

describe("localCandidates", () => {
  it("offers every sidebar page plus the notification centre, and every action", () => {
    const candidates = localCandidates("merchant")
    const pages = candidates.filter((item) => item.kind === "page")
    const actions = candidates.filter((item) => item.kind === "action")

    expect(pages.map((page) => page.href)).toContain("/products")
    expect(pages.map((page) => page.href)).toContain("/notifications")
    expect(actions.length).toBeGreaterThan(0)
  })

  it("gives every candidate a unique id, so two rows can never collide", () => {
    for (const app of ["merchant", "affiliate", "account", "admin"] as const) {
      const ids = localCandidates(app).map((item) => item.id)

      expect(new Set(ids).size).toBe(ids.length)
    }
  })

  it("never offers a page or an action the host does not have", () => {
    const affiliate = localCandidates("affiliate").map((item) => item.href ?? "")

    expect(affiliate).not.toContain("/transactions")
    expect(affiliate).toContain("/marketplace")
  })
})

describe("resultCandidates", () => {
  it("keeps the server's order inside a group and marks the section by source", () => {
    const candidates = resultCandidates(GROUPS)

    expect(candidates.map((item) => item.title)).toEqual(["Lagos guide", "Abuja guide", "AF-1001"])
    expect(candidates[0]?.section).toBe("result:my_products")
    expect(candidates[0]?.sourceRank).toBe(0)
    expect(candidates[2]?.sourceRank).toBe(0)
  })
})

describe("buildSections", () => {
  it("shows pages and actions, and no server groups, when the box is empty", () => {
    const sections = build("")

    expect(sections.map((section) => section.key)).toEqual(["pages", "actions"])
    expect(sections[0]?.items.length).toBeGreaterThan(0)
  })

  it("shows recent first when the box is empty and there is history", () => {
    const sections = build("", [
      { id: "merchant:page:/sales", count: 5, lastUsed: NOW },
      { id: "merchant:page:/products", count: 1, lastUsed: NOW },
    ])

    expect(sections[0]?.key).toBe("recent")
    expect(sections[0]?.items.map((item) => item.href)).toEqual(["/sales", "/products"])
  })

  it("drops a recent row that no longer exists instead of showing a dead link", () => {
    const sections = build("", [
      { id: "merchant:page:/deleted-screen", count: 9, lastUsed: NOW },
      { id: "merchant:page:/sales", count: 1, lastUsed: NOW },
    ])

    expect(sections[0]?.items.map((item) => item.href)).toEqual(["/sales"])
  })

  it("shows no recent section at all when the history is empty", () => {
    expect(build("").some((section) => section.key === "recent")).toBe(false)
  })

  it("keeps the server's groups in the server's order, after pages and actions", () => {
    const sections = build("guide")

    expect(sections.map((section) => section.key)).toEqual([
      "pages",
      "actions",
      "result:my_products",
      "result:my_sales",
    ])
    expect(sections[2]?.items.map((item) => item.title)).toEqual(["Lagos guide", "Abuja guide"])
  })

  it("draws no section for a group that came back with no rows", () => {
    // The server already drops empty groups, so this is the defensive case: a
    // heading with nothing under it must never reach the palette.
    const sections = buildSections({
      app: "merchant",
      pathname: "/products",
      query: "guide",
      groups: [{ source: "my_sales", label: "My sales", results: [] }],
      history: [],
      now: NOW,
    })

    expect(sections.some((section) => section.key === "result:my_sales")).toBe(false)
  })

  it("keeps every row the server matched, in the server's order", () => {
    // The server's SQL did the matching. The palette groups what it was given
    // rather than second-guessing it with a different scorer.
    const sections = build("guide")

    expect(sections.find((section) => section.key === "result:my_products")?.items.map((item) => item.title)).toEqual([
      "Lagos guide",
      "Abuja guide",
    ])
  })

  it("puts the section you are in above the rest, at the same tier", () => {
    const sections = build("")
    const pages = sections.find((section) => section.key === "pages")

    // "/products" is the current route, and it is the first page of the list.
    expect(pages?.items[0]?.href).toBe("/products")
  })
})

describe("resultCount and resultMessage", () => {
  it("counts only the server's rows, not the pages and actions", () => {
    expect(resultCount(build("guide"))).toBe(3)
    expect(resultCount(build(""))).toBe(0)
  })

  it("says the count in words, singular and plural", () => {
    expect(resultMessage(0, 0)).toBe("No results")
    expect(resultMessage(1, 0)).toBe("1 result")
    expect(resultMessage(5, 0)).toBe("5 results")
  })

  it("says when a source did not answer, without calling the search complete", () => {
    expect(resultMessage(4, 2)).toBe("4 results. Some sources did not answer in time.")
  })
})
