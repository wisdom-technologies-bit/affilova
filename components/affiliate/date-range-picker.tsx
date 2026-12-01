"use client"

import Link from "next/link"
import { useEffect, useId, useRef, useState } from "react"
import type { KeyboardEvent } from "react"

import { CaretDown } from "@/components/ds/icons"
import { RANGE_PRESETS, type RangePreset } from "@/lib/dates/lagos"
import { cn } from "@/lib/utils"

// The date range control: a segmented pill of four presets, and one button that
// opens the From, To and Apply fields in a popover.
//
// It is a real popover rather than a <details> disclosure, because a disclosure
// on a page header pushes the header down when it opens and cannot show which
// range is applied without being opened. This one:
//   * opens on the button and closes on Escape or a click outside;
//   * moves focus to the From field on open, and back to the button on Escape;
//   * says the range it is showing when a custom range is applied ("14 Nov to
//     20 Nov"), so the header answers the question without a click;
//   * submits the same GET form, with the same query parameters, to the same
//     path. A preset is still an ordinary link, so the range lives in the URL
//     and the page can be bookmarked, shared or reloaded.
//
// The panel is in the document whether it is open or not, marked hidden while it
// is closed: that keeps the markup server-rendered (so the page reads the same
// before any script runs) and keeps the fields one Tab away for a screen reader
// that has already expanded the button.
//
// The current preset is marked with aria-current and with the white segment, so
// it is not colour alone. Every segment is 44px tall, which is the touch minimum:
// this row is used on a phone as often as on a desktop.
//
// At 390 the pill row scrolls sideways instead of wrapping into three lines, and
// the panel opens full width underneath rather than as a popover, so nothing is
// ever clipped by the viewport.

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

/** "14 Nov", in Lagos time. The button has no room for the year, and the fields show it. */
const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Lagos",
  day: "2-digit",
  month: "short",
})

function shortDay(value: string): string {
  const date = new Date(`${value}T12:00:00Z`)

  return Number.isNaN(date.getTime()) ? value : SHORT_DAY.format(date)
}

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
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const firstField = useRef<HTMLInputElement | null>(null)
  const panelId = useId()

  const label = custom ? `${shortDay(value.from)} to ${shortDay(value.to)}` : "Custom range"

  useEffect(() => {
    if (!open) {
      return
    }

    firstField.current?.focus()

    function onPointerDown(event: Event): void {
      const target = event.target

      if (target instanceof Node && wrapper.current?.contains(target) === false) {
        setOpen(false)
      }
    }

    document.addEventListener("pointerdown", onPointerDown)

    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
    }
  }, [open])

  function close(returnFocus: boolean): void {
    setOpen(false)

    if (returnFocus) {
      trigger.current?.focus()
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape" && open) {
      event.stopPropagation()
      close(true)
    }
  }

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

      <div ref={wrapper} className="relative min-w-0" onKeyDown={onKeyDown}>
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-haspopup="dialog"
          onClick={() => {
            setOpen((current) => !current)
          }}
          className={cn(
            "focus-ring inline-flex h-control-md w-full items-center justify-center gap-2 rounded-full border px-4 text-small transition-colors duration-150 sm:w-auto",
            custom
              ? "border-brand-600 bg-brand-50 font-medium text-brand-700"
              : "border-border-control bg-background text-foreground hover:bg-surface-muted",
          )}
        >
          {label}
          <CaretDown
            className={cn("h-4 w-4 transition-transform duration-150", open ? "rotate-180" : "")}
            aria-hidden="true"
          />
        </button>

        <form
          id={panelId}
          method="get"
          action={basePath}
          role="dialog"
          aria-label="Choose a custom date range"
          className={cn(
            "mt-2 w-full rounded-2xl border border-border bg-background p-4 shadow-overlay sm:absolute sm:right-0 sm:top-full sm:z-20 sm:w-72",
            open ? "" : "hidden",
          )}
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
                ref={firstField}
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
      </div>
    </div>
  )
}
