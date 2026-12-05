#!/usr/bin/env node
// The Playwright run, as a markdown block for the GitHub job summary.
//
// Reads the JSON report the CI run writes (playwright.config.ts adds the reporter
// on CI) and prints one table: every scenario, whether it passed, failed, was
// flaky or was skipped, and how long it took. Written to stdout so the workflow
// can append it to $GITHUB_STEP_SUMMARY.
//
// It prints titles and statuses only. A Playwright JSON report carries the test
// title, the project, the status and the error message; nothing here prints an
// error's stack, and nothing here can print an address or a token because the
// report does not hold one.

import { existsSync, readFileSync } from "node:fs"

const REPORT = process.argv[2] ?? "playwright-report/results.json"

const MARK = {
  expected: "✅ passed",
  unexpected: "❌ failed",
  flaky: "⚠️ flaky",
  skipped: "⏭️ skipped",
}

function seconds(ms) {
  if (typeof ms !== "number" || Number.isNaN(ms)) {
    return "—"
  }

  return `${(ms / 1000).toFixed(1)}s`
}

function escape(value) {
  return String(value).replace(/\|/g, "\\|")
}

/** Every spec in the report, with the suite titles that lead to it. */
function collect(suites, prefix, rows) {
  for (const suite of suites ?? []) {
    const path = suite.title === undefined || suite.title === "" ? prefix : [...prefix, suite.title]

    for (const spec of suite.specs ?? []) {
      // A spec can hold several tests (one per project, plus retries). The worst
      // outcome is the one worth reporting.
      const tests = spec.tests ?? []
      const statuses = tests.map((test) => test.status ?? "skipped")
      const status = statuses.includes("unexpected")
        ? "unexpected"
        : statuses.includes("flaky")
          ? "flaky"
          : statuses.includes("expected")
            ? "expected"
            : "skipped"
      // The duration lives on each attempt, not on the test: a retried test has
      // two results, and the time worth reporting is the one that passed.
      const duration = tests.reduce((total, test) => {
        const results = Array.isArray(test.results) ? test.results : []
        const last = results[results.length - 1]

        return total + (typeof last?.duration === "number" ? last.duration : 0)
      }, 0)

      rows.push({
        title: [...path, spec.title].join(" › "),
        status,
        duration,
      })
    }

    collect(suite.suites, path, rows)
  }
}

function main() {
  if (!existsSync(REPORT)) {
    process.stdout.write(
      "### E2E summary\n\nNo Playwright report was written, so the run stopped before it reached " +
        "the browser. Read the log of the run step: the stack, the fake providers or the build " +
        "failed first.\n",
    )

    return
  }

  let report

  try {
    report = JSON.parse(readFileSync(REPORT, "utf8"))
  } catch {
    process.stdout.write("### E2E summary\n\nThe Playwright report could not be read.\n")

    return
  }

  const rows = []

  collect(report.suites, [], rows)

  const stats = report.stats ?? {}
  const counts = {
    passed: rows.filter((row) => row.status === "expected").length,
    failed: rows.filter((row) => row.status === "unexpected").length,
    flaky: rows.filter((row) => row.status === "flaky").length,
    skipped: rows.filter((row) => row.status === "skipped").length,
  }

  const lines = ["### E2E summary", ""]

  lines.push(
    `${counts.passed} passed, ${counts.failed} failed, ${counts.flaky} flaky, ` +
      `${counts.skipped} skipped · ${seconds(stats.duration)}`,
  )

  lines.push("")
  lines.push("| Scenario | Result | Time |")
  lines.push("| --- | --- | --- |")

  for (const row of rows) {
    lines.push(`| ${escape(row.title)} | ${MARK[row.status] ?? row.status} | ${seconds(row.duration)} |`)
  }

  if (counts.failed > 0) {
    lines.push("")
    lines.push(
      "A failure here is a stop: docs/e2e.md lists what each scenario proves and what a failure " +
        "in it means for the owner.",
    )
  }

  if (counts.flaky > 0) {
    lines.push("")
    lines.push(
      "A flaky scenario passed on its retry. It is not a pass: open the trace in the uploaded " +
        "artifact and fix the race.",
    )
  }

  lines.push("")

  process.stdout.write(`${lines.join("\n")}\n`)
}

main()
