import Link from "next/link"

import { CaretDown } from "@/components/ds/icons"
import { RANGE_PRESETS, type RangePreset } from "@/lib/dates/lagos"
import { cn } from "@/lib/utils"

// The date range control: a segmented pill of four presets, and one button that
// reveals the From, To and Apply fields.
//
// It is plain HTML on purpose, and it works before any JavaScript loads:
//   * a preset is an ordinary link, so the range lives in the URL and the page
//     can be bookmarked, shared or reloaded;
//   * the custom range is a <details> disclosure holding a GET form, so the
//     keyboard story is the browser's own (Enter or Space opens it, Tab walks
//     into the fields, Enter submits) and nothing has to be reimplemented;
//   * the query parameters are exactly the ones the page already reads: `preset`,
//     `from`, `to`, plus whatever else the caller passes through.
//
// The current preset is marked with aria-current and with the white segment, so
// it is not colour alone. Every segment is 44px tall, which is the touch minimum:
// this row is used on a phone as often as on a desktop.
//
// At 390 the pill row scrolls sideways instead of wrapping into three lines, and
// the custom panel opens full width underneath rather than as a popover, so
// nothing is ever clipped by the viewport.

function buildHref(
  basePath: string,
  params: Readonly<Record<string, string | undefined>>,
  preset: RangePreset,
): string {
  const search = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, value)
    }
  }

  search.set("preset", preset)

  return `${basePath}?${search.toString()}`
}

const SEGMENT =
  "focus-ring inline-flex h-control-md shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-small transition-colors duration-150"

const DATE_INPUT =
  "focus-ring mt-1 h-control-md w-full rounded-control border border-border-control bg-background px-3 text-dense text-foreground"

export function DateRangePicker({
  value,
  basePath,
  params = {},
  today,
}: {
  value: { preset: RangePreset; from: string; to: string }
  basePath: string
  params?: Readonly<Record<string, string | undefined>>
  today: string
}) {
  const custom = value.preset === "custom"

  return (
    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
      <nav aria-label="Date range" className="min-w-0 sm:w-auto">
        {/* The row scrolls sideways on a phone rather than wrapping, and it is
            never wider than the column it sits in: a negative margin here pushed
            the whole page 13px wider than the viewport. */}
        <ul
          className="flex w-full min-w-0 gap-1 overflow-x-auto rounded-full py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-auto sm:bg-surface-muted sm:px-1"
        >
          {RANGE_PRESETS.filter((preset) => preset.value !== "custom").map((preset) => {
            const current = preset.value === value.preset

            return (
              <li key={preset.value} className="flex">
                <Link
                  href={buildHref(basePath, params, preset.value)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    SEGMENT,
                    current
                      ? "bg-background font-medium text-foreground shadow-card"
                      : "text-text-muted hover:bg-background/60 hover:text-foreground",
                  )}
                >
                  {preset.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <details className="group relative min-w-0">
        <summary
          className={cn(
            "focus-ring inline-flex h-control-md w-full cursor-pointer list-none items-center justify-center gap-2 rounded-full border px-4 text-small transition-colors duration-150 sm:w-auto [&::-webkit-details-marker]:hidden",
            custom
              ? "border-brand-600 bg-brand-50 font-medium text-brand-700"
              : "border-border-control bg-background text-foreground hover:bg-surface-muted",
          )}
        >
          Custom range
          <CaretDown
            className="h-4 w-4 transition-transform duration-150 group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>

        <form
          method="get"
          action={basePath}
          className="mt-2 rounded-2xl border border-border bg-background p-4 shadow-overlay sm:absolute sm:right-0 sm:top-full sm:z-20 sm:mt-2 sm:w-72"
        >
          <input type="hidden" name="preset" value="custom" />
          {Object.entries(params).map(([key, paramValue]) =>
            paramValue === undefined || paramValue === "" ? null : (
              <input key={key} type="hidden" name={key} value={paramValue} />
            ),
          )}

          <div className="grid gap-3">
            <div>
              <label htmlFor="range-from" className="block text-small font-medium text-text-muted">
                From
              </label>
              <input
                id="range-from"
                name="from"
                type="date"
                defaultValue={value.from}
                max={today}
                className={DATE_INPUT}
              />
            </div>

            <div>
              <label htmlFor="range-to" className="block text-small font-medium text-text-muted">
                To
              </label>
              <input
                id="range-to"
                name="to"
                type="date"
                defaultValue={value.to}
                max={today}
                className={DATE_INPUT}
              />
            </div>

            <button
              type="submit"
              className="focus-ring inline-flex h-control-md items-center justify-center rounded-control bg-brand-600 px-4 text-small font-medium text-background transition-colors duration-150 hover:bg-brand-700"
            >
              Apply range
            </button>
          </div>
        </form>
      </details>
    </div>
  )
}
