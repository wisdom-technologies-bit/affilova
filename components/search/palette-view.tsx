"use client"

import type { ReactNode } from "react"

import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { CircleNotch, WarningCircle } from "@/components/ds/icons"
import { cn } from "@/lib/utils"

// The palette, drawn.
//
// Presentational on purpose: every state is a prop, so the empty state, the
// loading state, the offline state, a grouped list of results and an AI
// interpretation can all be rendered and asserted without a browser, a network
// or a timer. The stateful half is components/search/palette.tsx.
//
// The listbox semantics come from cmdk: the input is a combobox, the list is a
// listbox, and the active row is announced through aria-activedescendant. Filtering
// is turned off (`shouldFilter={false}`) because ranking is ours: cmdk would sort
// by its own scoring and quietly disagree with lib/search/rank.ts.
//
// A live region says how many results arrived, once per answer, because a screen
// reader has no way to see a list change under it.

export type PaletteStatus = "idle" | "loading" | "ready" | "error" | "offline"

export interface PaletteItem {
  id: string
  title: string
  subtitle?: string
  href: string | null
  icon: ReactNode
  /** Shown at the right: "Page", "Action", or the source's name. */
  hint?: string
}

export interface PaletteSection {
  key: string
  label: string
  items: readonly PaletteItem[]
}

export interface AiView {
  state: "idle" | "loading" | "ok" | "failed" | "limited"
  /** The chips, when the interpretation succeeded. */
  chips?: readonly { key: string; label: string }[]
  /** The sentence to show when it failed or was limited. */
  message?: string
}

export interface PaletteViewProps {
  query: string
  onQueryChange: (value: string) => void
  onSelect: (item: PaletteItem) => void
  sections: readonly PaletteSection[]
  status: PaletteStatus
  /** "5 results", announced politely once. */
  liveMessage: string
  ai: AiView | null
  /** Shown when the history is not empty. */
  onClearRecent?: () => void
  hasRecent: boolean
  /** The action that navigates with the interpreted filters. */
  onShowAiResults?: () => void
  onRemoveChip?: (key: string) => void
  className?: string
}

function Loading(): ReactNode {
  return (
    <div className="flex items-center gap-2 px-3 py-6 text-small text-text-muted" aria-busy="true">
      <CircleNotch size="sm" aria-hidden="true" />
      Searching your records
    </div>
  )
}

function ErrorState(): ReactNode {
  return (
    <div className="flex items-start gap-2 px-3 py-6 text-small text-text-muted">
      <WarningCircle size="sm" aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>Search is unavailable right now. Your pages and actions still work.</span>
    </div>
  )
}

function OfflineState(): ReactNode {
  return (
    <div className="flex items-start gap-2 px-3 py-6 text-small text-text-muted">
      <WarningCircle size="sm" aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>You are offline. Pages and actions still work; your records need a connection.</span>
    </div>
  )
}

export function PaletteView({
  query,
  onQueryChange,
  onSelect,
  sections,
  status,
  liveMessage,
  ai,
  onClearRecent,
  hasRecent,
  onShowAiResults,
  onRemoveChip,
  className,
}: PaletteViewProps) {
  const empty = sections.every((section) => section.items.length === 0)

  return (
    <Command
      shouldFilter={false}
      label="Search"
      className={cn("flex h-full w-full flex-col bg-background", className)}
    >
      <div className="flex items-center border-b border-border px-3">
        <CommandInput
          value={query}
          onValueChange={onQueryChange}
          placeholder="Search pages, actions and your records"
          aria-label="Search"
          className="h-12 text-dense"
        />
      </div>

      <CommandList className="max-h-[min(60vh,28rem)] px-2 py-2" aria-label="Search results">
        {status === "loading" ? <Loading /> : null}
        {status === "error" ? <ErrorState /> : null}
        {status === "offline" ? <OfflineState /> : null}

        {status !== "loading" && empty && query.trim().length > 0 ? (
          <p className="px-3 py-8 text-center text-small text-text-muted">
            Nothing matched. Try fewer words, or a different spelling.
          </p>
        ) : null}

        {sections.map((section) => {
          if (section.items.length === 0) {
            return null
          }

          return (
            <CommandGroup
              key={section.key}
              heading={section.label}
            >
              {section.items.map((item) => (
                <CommandItem
                  key={item.id}
                  value={item.id}
                  onSelect={() => onSelect(item)}
                  className="min-h-control-md gap-3 rounded-control px-2 py-2 text-dense"
                >
                  <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center text-text-muted">
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.title}</span>
                    {item.subtitle === undefined || item.subtitle === "" ? null : (
                      <span className="mt-0.5 block truncate text-caption text-text-subtle">
                        {item.subtitle}
                      </span>
                    )}
                  </span>
                  {item.hint === undefined ? null : (
                    <span className="shrink-0 text-caption text-text-subtle">{item.hint}</span>
                  )}
                </CommandItem>
              ))}

              {section.key === "recent" && onClearRecent !== undefined ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClearRecent}
                    className="focus-ring inline-flex min-h-control-sm items-center rounded-sm px-2 text-caption font-normal text-text-subtle hover:text-foreground hover:underline max-sm:min-h-control-md"
                  >
                    Clear recent searches
                  </button>
                </div>
              ) : null}
            </CommandGroup>
          )
        })}

        {ai === null ? null : (
          <CommandGroup heading="Ask in plain English">
            {ai.state === "loading" ? (
              <div className="flex items-center gap-2 px-2 py-3 text-small text-text-muted" aria-busy="true">
                <CircleNotch size="sm" aria-hidden="true" />
                Reading your question
              </div>
            ) : null}

            {ai.state === "failed" || ai.state === "limited" ? (
              <p className="px-2 py-3 text-small text-text-muted">{ai.message}</p>
            ) : null}

            {ai.state === "ok" ? (
              <div className="px-2 py-2">
                <p className="text-caption text-text-subtle">Filters I understood</p>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {(ai.chips ?? []).map((chip) => (
                    <li key={chip.key}>
                      <span className="inline-flex items-center gap-1 rounded-full border border-border-control bg-surface-muted px-2 py-0.5 text-caption text-foreground">
                        {chip.label}
                        {onRemoveChip === undefined ? null : (
                          <button
                            type="button"
                            onClick={() => onRemoveChip(chip.key)}
                            aria-label={`Remove ${chip.label}`}
                            className="focus-ring -mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-small text-text-muted hover:bg-surface hover:text-foreground max-sm:h-control-md max-sm:w-control-md"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={onShowAiResults}
                  className="focus-ring mt-2 inline-flex min-h-control-md items-center rounded-md border border-border-control bg-background px-3 text-small font-medium text-foreground hover:bg-surface-muted"
                >
                  Show results
                </button>
                <p className="mt-2 text-caption text-text-subtle">
                  Your question is sent to Groq to read it. Nothing else is shared.
                </p>
              </div>
            ) : null}
          </CommandGroup>
        )}
      </CommandList>

      <div className="flex flex-wrap items-center gap-3 border-t border-border px-3 py-2 text-caption text-text-subtle">
        <span className="flex items-center gap-1">
          <kbd className="rounded-sm border border-border px-1">↑</kbd>
          <kbd className="rounded-sm border border-border px-1">↓</kbd>
          to move
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded-sm border border-border px-1">Enter</kbd>
          to open
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded-sm border border-border px-1">Esc</kbd>
          to close
        </span>
        {hasRecent ? null : <span className="ml-auto">Tip: press / anywhere to search</span>}
      </div>

      <p aria-live="polite" className="sr-only">
        {liveMessage}
      </p>
    </Command>
  )
}
