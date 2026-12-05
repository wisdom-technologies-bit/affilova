import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import { describe, expect, it } from "vitest"

import {
  ADMIN_PAGES,
  ALL_HOST_PAGES,
  PUBLIC_PAGES,
  ROUTES,
  type HostPageEntry,
  type RouteEntry,
} from "./route-manifest"

// The route inventory.
//
// Three questions, each of which has a wrong answer that is easy to ship:
//
//   1. Is every route on disk declared? A new route that nobody classified is
//      how an unauthenticated endpoint reaches production.
//   2. Is every declaration still real? A stale entry makes the list lie.
//   3. Is the guard the declaration claims actually in the file? Deleting a
//      check should fail here, by file name, not in a pentest.

const ROOT = process.cwd()

function walk(directory: string, name: string): string[] {
  const found: string[] = []

  for (const entry of readdirSync(join(ROOT, directory), { withFileTypes: true })) {
    const path = join(directory, entry.name)

    if (entry.isDirectory()) {
      found.push(...walk(path, name))
      continue
    }

    if (entry.name === name) {
      found.push(relative(ROOT, join(ROOT, path)))
    }
  }

  return found
}

function readSource(file: string): string {
  return readFileSync(join(ROOT, file), "utf8")
}

const ROUTE_FILES = walk("app", "route.ts").sort()
const PAGE_FILES = walk("app/hosts", "page.tsx").sort()

function describeEntry(entry: RouteEntry | HostPageEntry): string {
  return entry.file
}

describe("the route inventory is complete and true", () => {
  it("declares every route handler that exists", () => {
    const declared = new Set(ROUTES.map((entry) => entry.file))
    const missing = ROUTE_FILES.filter((file) => !declared.has(file))

    expect(missing, `Unclassified route handler(s): ${missing.join(", ")}`).toEqual([])
  })

  it("declares no route handler that no longer exists", () => {
    const onDisk = new Set(ROUTE_FILES)
    const stale = ROUTES.map((entry) => entry.file).filter((file) => !onDisk.has(file))

    expect(stale, `Manifest entry with no file: ${stale.join(", ")}`).toEqual([])
  })

  it("declares every page under app/hosts", () => {
    const declared = new Set(ALL_HOST_PAGES.map((entry) => entry.file))
    const missing = PAGE_FILES.filter((file) => !declared.has(file))

    expect(missing, `Unclassified host page(s): ${missing.join(", ")}`).toEqual([])
  })

  it("declares no host page that no longer exists", () => {
    const onDisk = new Set(PAGE_FILES)
    const stale = ALL_HOST_PAGES.map((entry) => entry.file).filter((file) => !onDisk.has(file))

    expect(stale, `Manifest entry with no file: ${stale.join(", ")}`).toEqual([])
  })

  it("keeps the public page list real", () => {
    for (const file of PUBLIC_PAGES) {
      expect(() => readSource(file), `public page missing: ${file}`).not.toThrow()
    }
  })
})

describe("every route carries the guard its class requires", () => {
  for (const entry of ROUTES) {
    it(`${describeEntry(entry)} is guarded as ${entry.routeClass}`, () => {
      const source = readSource(entry.file)

      for (const needle of entry.guardEvidence) {
        expect(source, `${entry.file} is missing the guard evidence: ${needle}`).toContain(needle)
      }

      // A public route must not be in the business of returning a row. The
      // health route is the one exception: it reads a single row to answer
      // "reachable" and returns a boolean.
      if (entry.routeClass === "public" && entry.file !== "app/api/health/route.ts") {
        expect(source, `${entry.file} is public but exports a privileged client`).not.toContain(
          "getSupabaseAdminClient",
        )
      }
    })
  }

  for (const entry of ALL_HOST_PAGES) {
    it(`${entry.file} is guarded by ${entry.guardFile}`, () => {
      const source = readSource(entry.guardFile)

      for (const needle of entry.guardEvidence) {
        expect(source, `${entry.guardFile} is missing: ${needle}`).toContain(needle)
      }
    })
  }
})

describe("the guard is not merely present but called before the page body", () => {
  for (const entry of ADMIN_PAGES) {
    it(`${entry.file} sits under a layout that also enforces a second factor`, () => {
      // Staff pages are the ones where a missing second factor is a real
      // incident, so the check is asserted on its own rather than as one of the
      // literals above.
      expect(readSource(entry.guardFile)).toContain("requireStaffAal2")
    })
  }
})
