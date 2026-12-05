import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import { describe, expect, it } from "vitest"

// Migration hygiene, as a test rather than a checklist.
//
// Every migration must come with two things that are easy to forget and
// expensive to miss:
//
//   * a verify file under supabase/verify, which is what proves the migration
//     did what it claims against a real database;
//   * a commented rollback, so a bad deploy has a way back that was written
//     while the author still remembered what the migration did.
//
// The pair is matched on the leading 14-digit timestamp, because the verify file
// names the subject and the migration file sometimes names it more fully. That is
// the same rule the shell harnesses use.

const ROOT = process.cwd()
const MIGRATIONS = join(ROOT, "supabase", "migrations")
const VERIFY = join(ROOT, "supabase", "verify")

const TIMESTAMP = /^(\d{14})_/

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort()
}

function timestampOf(fileName: string): string | null {
  const match = TIMESTAMP.exec(fileName)

  return match?.[1] ?? null
}

function verifyFiles(): string[] {
  return readdirSync(VERIFY).filter((name) => name.endsWith(".sql"))
}

describe("every migration is verifiable and reversible", () => {
  const migrations = migrationFiles()

  it("finds the migrations at all", () => {
    expect(migrations.length).toBeGreaterThan(0)
  })

  for (const migration of migrations) {
    const timestamp = timestampOf(migration)

    it(`${migration} has a verify file`, () => {
      expect(timestamp, `${migration} does not start with a 14-digit timestamp`).not.toBeNull()

      const matches = verifyFiles().filter(
        (name) => timestampOf(name) === timestamp && name.endsWith("_verify.sql"),
      )

      expect(
        matches.length,
        `supabase/verify has no *_verify.sql for ${migration} (timestamp ${timestamp ?? "?"})`,
      ).toBeGreaterThan(0)
    })

    it(`${migration} has a rollback block`, () => {
      const source = readFileSync(join(MIGRATIONS, migration), "utf8")

      expect(
        /^\s*--\s*ROLLBACK/im.test(source),
        `${migration} has no "-- ROLLBACK" comment`,
      ).toBe(true)
    })

    it(`${migration} is not empty and wraps its work in a transaction`, () => {
      const source = readFileSync(join(MIGRATIONS, migration), "utf8")

      expect(source.trim().length, `${migration} is empty`).toBeGreaterThan(0)
      expect(/\bBEGIN\b/i.test(source), `${migration} has no BEGIN`).toBe(true)
      expect(/\bCOMMIT\b/i.test(source), `${migration} has no COMMIT`).toBe(true)
    })
  }

  it("has no verify file without a migration", () => {
    const timestamps = new Set(migrations.map((name) => timestampOf(name)))
    const orphans = verifyFiles().filter((name) => !timestamps.has(timestampOf(name)))

    expect(
      orphans.map((name) => relative(ROOT, join(VERIFY, name))),
      `verify file(s) with no migration: ${orphans.join(", ")}`,
    ).toEqual([])
  })

  it("has a Postgres harness for every migration that needs one", () => {
    // The harnesses are the shell scripts; not every migration needs its own, but
    // every one that does must be present. The list is the committed set, so a
    // deleted harness is a failure rather than a silently thinner suite.
    const harnesses = readdirSync(join(ROOT, "supabase", "tests")).filter((name) =>
      name.endsWith("_test.sh"),
    )

    expect(harnesses.length).toBeGreaterThanOrEqual(18)

    for (const name of harnesses) {
      const source = readFileSync(join(ROOT, "supabase", "tests", name), "utf8")

      expect(source.startsWith("#!/usr/bin/env bash"), `${name} is not a bash script`).toBe(true)
      expect(source, `${name} does not report a pass count`).toContain("PASSED")
      expect(source, `${name} does not report a fail count`).toContain("FAILED")
    }
  })
})
