"use client"

import { useId, useState } from "react"

import { InteractiveChart } from "@/components/charts/interactive-chart"
import type { ReconciliationRunSummary } from "@/lib/admin/screen-types"
import { formatLagosDate } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"

import { BUTTON_SECONDARY, EmptyBlock, StatusTag } from "./ui"

// The thirty-run history, as a chart.
//
// A finance person opens this to answer one question: has the difference been
// moving, and did it ever go the other way? A table answers it only by reading
// thirty rows, so the table is the alternative and the chart is the screen. The
// table is still here, in full, behind "View as table", because a chart is a
// shape and a person reconciling a day needs the numbers.
//
// The height is the same in the loaded, loading and empty states: the card does
// not jump when the data lands. The chart itself draws a signed axis, so a run
// that found more money at Paystack than in the ledger points the other way from
// one that found less.

/** The plot's height, the same in every state of this card. */
const PLOT_HEIGHT = "h-56"

/** The card's minimum height, so the table and the chart occupy the same box. */
const CARD_HEIGHT = "min-h-[22rem]"

/** The old table, kept whole: it is the alternative, not a summary. */
export function ReconciliationTable({ runs }: { runs: readonly ReconciliationRunSummary[] }) {
  return (
    <div className="max-h-80 overflow-y-auto">
      <table className="w-full text-dense">
        <caption className="sr-only">The last 30 reconciliation runs, newest first</caption>
        <thead>
          <tr className="text-left text-text-muted">
            <th scope="col" className="py-2 pr-4 font-medium">
              Day
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              Difference
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              Checked
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Mismatches
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id} className="border-t border-border">
              <td className="py-2 pr-4">{runDay(run.runDate)}</td>
              <td className="py-2 pr-4 text-right tabular-nums">
                {run.diffKobo === BigInt(0) ? "None" : formatNaira(run.diffKobo)}
              </td>
              <td className="py-2 pr-4 text-right tabular-nums">{run.transactionsChecked}</td>
              <td className="py-2 text-right tabular-nums">{run.mismatchesFound}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function runDay(value: string | null): string {
  if (value === null || value === "") {
    return "No date"
  }

  return formatLagosDate(`${value}T12:00:00Z`)
}

function differenceWords(diffKobo: bigint): string {
  if (diffKobo === BigInt(0)) {
    return "No difference"
  }

  return `${formatNaira(diffKobo)} difference`
}

/** The sentence the chart's aria-label carries: what it plots, in numbers. */
function chartLabel(runs: readonly ReconciliationRunSummary[]): string {
  if (runs.length === 0) {
    return "No reconciliation runs yet."
  }

  const largest = runs.reduce(
    (best, run) => {
      const value = Number(run.diffKobo)

      return {
        low: Math.min(best.low, value),
        high: Math.max(best.high, value),
      }
    },
    { low: 0, high: 0 },
  )

  const withMismatches = runs.filter((run) => run.mismatchesFound > 0).length
  const span =
    largest.low === largest.high
      ? "no difference on any run"
      : `${formatNaira(largest.low)} to ${formatNaira(largest.high)}`

  return `Balance difference for the last ${runs.length} reconciliation runs, ${span}. ${withMismatches} ${
    withMismatches === 1 ? "run found mismatches" : "runs found mismatches"
  }.`
}

/** The chart, the chips and the table alternative for the last thirty runs. */
export function ReconciliationHistory({
  runs,
  loading = false,
  initialAsTable = false,
}: {
  runs: readonly ReconciliationRunSummary[]
  loading?: boolean
  /** Open on the table. Used by the review pages, which cannot click. */
  initialAsTable?: boolean
}) {
  const [asTable, setAsTable] = useState(initialAsTable)
  const panelId = useId()

  if (loading) {
    return (
      <div className={CARD_HEIGHT}>
        <div className={`${PLOT_HEIGHT} animate-pulse rounded-md bg-surface-muted`} aria-hidden="true" />
        <p role="status" aria-live="polite" className="mt-3 text-dense text-text-muted">
          Loading the last 30 runs.
        </p>
      </div>
    )
  }

  if (runs.length === 0) {
    return (
      <div className={CARD_HEIGHT}>
        <div className={`${PLOT_HEIGHT} flex items-center justify-center`}>
          <EmptyBlock
            title="No history yet"
            hint="Each run adds one bar. Until a run has happened there is nothing to compare."
          />
        </div>
      </div>
    )
  }

  // The chart reads left to right in time; the table stays newest first, which
  // is the order a person scans it in.
  const chronological = [...runs].reverse()
  const days = chronological.map((run) => (run.runDate === null ? "" : run.runDate.slice(0, 10)))
  const withMismatches = chronological.filter((run) => run.mismatchesFound > 0)

  return (
    <div className={CARD_HEIGHT}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-dense text-text-muted">
          The difference each run found. A bar above the line means Paystack held more than the
          ledger; below it, less.
        </p>
        <button
          type="button"
          className={BUTTON_SECONDARY}
          aria-expanded={asTable}
          aria-controls={panelId}
          onClick={() => {
            setAsTable((value) => !value)
          }}
        >
          {asTable ? "View as chart" : "View as table"}
        </button>
      </div>

      <div id={panelId} className="mt-3">
        {asTable ? (
          <ReconciliationTable runs={runs} />
        ) : (
          <>
            <InteractiveChart
              days={days}
              series={[
                {
                  name: "Difference",
                  kind: "money",
                  values: chronological.map((run) => Number(run.diffKobo)),
                },
              ]}
              detail={[
                {
                  name: "Checked",
                  kind: "count",
                  values: chronological.map((run) => run.transactionsChecked),
                },
                {
                  name: "Mismatches",
                  kind: "count",
                  values: chronological.map((run) => run.mismatchesFound),
                },
              ]}
              variant="bars"
              heightClass={PLOT_HEIGHT}
              label={chartLabel(runs)}
              baseline={0}
              baselineLabel="No difference"
            />

            {withMismatches.length === 0 ? (
              <p className="mt-3 text-dense text-text-muted">
                Every run in this list found no mismatch.
              </p>
            ) : (
              <div className="mt-3">
                <p className="text-caption font-medium text-text-muted">
                  Runs that found something to check
                </p>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {withMismatches.map((run) => (
                    <li key={run.id}>
                      <StatusTag tone="warning">
                        {runDay(run.runDate)}:{" "}
                        {run.mismatchesFound === 1 ? "1 mismatch" : `${run.mismatchesFound} mismatches`}
                      </StatusTag>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="sr-only">
              {withMismatches.length === 0
                ? "No run in this list found a mismatch."
                : `Runs that found something to check: ${withMismatches
                    .map(
                      (run) =>
                        `${runDay(run.runDate)}, ${run.mismatchesFound} ${
                          run.mismatchesFound === 1 ? "mismatch" : "mismatches"
                        }, ${differenceWords(run.diffKobo)}`,
                    )
                    .join(". ")}.`}
            </p>
          </>
        )}
      </div>
    </div>
  )
}
