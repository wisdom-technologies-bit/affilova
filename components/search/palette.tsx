"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { usePathname, useRouter } from "next/navigation"

import {
  ArrowSquareOut,
  Bank,
  ChartLine,
  ChatCircle,
  Coins,
  CreditCard,
  Flag,
  GearSix,
  House,
  LinkSimple,
  MagnifyingGlass,
  Package,
  Percent,
  Plus,
  Receipt,
  ShoppingBag,
  SquaresFour,
  Storefront,
  User,
  Users,
  type IconComponent,
} from "@/components/ds/icons"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import {
  interpretSearchAction,
  searchAction,
} from "@/lib/search/actions"
import type { Interpretation } from "@/lib/search/nl2filter"
import { looksLikeSentence, pathWithParams, screensForApp } from "@/lib/search/nl2filter"
import { browserStorage, readRecent, recentKey, recordUse, toHistoryMap, writeRecent } from "@/lib/search/recent"
import { buildSections, resultCount, resultMessage } from "@/lib/search/sections"
import type { SearchApp, SearchGroup } from "@/lib/search/types"

import { PaletteView, type AiView, type PaletteItem, type PaletteStatus } from "./palette-view"

// The command palette.
//
// Everything the brief asks for that is not drawing:
//
//   * Cmd/Ctrl+K opens it from anywhere, "/" opens it when focus is not in an
//     input, and Escape closes it and returns focus (Radix does the return, and
//     lib/a11y/focus-return.ts is the rule behind it).
//   * Typing is debounced by 150 ms, and a superseded request is cancelled by a
//     sequence number rather than by aborting a fetch: the answer is thrown away,
//     which is what matters, and no state is set from a stale reply.
//   * Ranking is lib/search/rank.ts, with the history this browser keeps. The
//     query never leaves the browser except as a search term to the actor's own
//     database, and never appears in a log.
//   * The AI row only appears when the query looks like a sentence and the
//     deployment has a key. The interpretation is shown as chips before anything
//     navigates: the model never moves the person anywhere by itself.

const DEBOUNCE_MS = 150
const MIN_QUERY = 2

const ICONS: Record<string, IconComponent> = {
  "squares-four": SquaresFour,
  package: Package,
  receipt: Receipt,
  users: Users,
  "chart-line": ChartLine,
  storefront: Storefront,
  "book-open": Package,
  "credit-card": CreditCard,
  "gear-six": GearSix,
  "link-simple": LinkSimple,
  bank: Bank,
  coins: Coins,
  percent: Percent,
  "chat-circle": ChatCircle,
  house: House,
  "shopping-bag": ShoppingBag,
  "arrows-left-right": ArrowSquareOut,
  shield: Flag,
  "pencil-line": Plus,
  user: User,
  plus: Plus,
  flag: Flag,
  bell: MagnifyingGlass,
  "magnifying-glass": MagnifyingGlass,
}

function iconFor(key: string): React.ReactNode {
  const Icon = ICONS[key] ?? MagnifyingGlass

  return <Icon size="sm" />
}

export interface PaletteProps {
  app: SearchApp
  userId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * The palette panel's classes.
 *
 * Exported because the design-review page draws the same panel: it was written
 * with its own copy of these classes, the two drifted, and a screenshot then
 * showed a close button the product does not have. One string, two callers.
 */
export const PALETTE_PANEL_CLASS =
  "top-[15%] max-h-[85vh] translate-y-0 gap-0 overflow-hidden p-0 shadow-overlay max-sm:inset-0 max-sm:top-0 max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0"

/**
 * On a phone the panel is the whole screen and this button is the only visible
 * way out, so it takes the 44px touch size there.
 */
export const PALETTE_CLOSE_CLASS = "max-sm:h-control-md max-sm:w-control-md"

export function SearchPalette({ app, userId, open, onOpenChange }: PaletteProps) {
  const router = useRouter()
  const pathname = usePathname()

  const [query, setQuery] = useState("")
  const [groups, setGroups] = useState<readonly SearchGroup[]>([])
  const [skipped, setSkipped] = useState(0)
  const [status, setStatus] = useState<PaletteStatus>("idle")
  const [history, setHistory] = useState<readonly { id: string; count: number; lastUsed: number }[]>([])
  const [ai, setAi] = useState<AiView | null>(null)
  const [interpretation, setInterpretation] = useState<{
    path: string
    value: Interpretation
  } | null>(null)
  const [live, setLive] = useState("")

  const sequence = useRef(0)
  const key = recentKey(userId, app)

  // The history is read when the palette opens, so a use from another tab is
  // picked up without a reload.
  useEffect(() => {
    if (!open) {
      return
    }

    setHistory(readRecent(browserStorage(), key))
  }, [open, key])

  // Online and offline: the palette says which, rather than failing quietly.
  useEffect(() => {
    if (!open) {
      return
    }

    const onOffline = (): void => {
      setStatus("offline")
    }

    const onOnline = (): void => {
      setStatus("idle")
    }

    window.addEventListener("offline", onOffline)
    window.addEventListener("online", onOnline)

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setStatus("offline")
    }

    return () => {
      window.removeEventListener("offline", onOffline)
      window.removeEventListener("online", onOnline)
    }
  }, [open])

  // The debounced search, with a sequence number so a late answer is dropped.
  useEffect(() => {
    const trimmed = query.trim()

    if (trimmed.length < MIN_QUERY) {
      setGroups([])
      setSkipped(0)
      setStatus("idle")
      setLive("")

      return
    }

    const current = sequence.current + 1
    sequence.current = current

    const timer = setTimeout(() => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setStatus("offline")

        return
      }

      setStatus("loading")

      void searchAction({ query: trimmed })
        .then((result) => {
          if (sequence.current !== current) {
            return
          }

          if (!result.ok) {
            setStatus("error")
            setLive("")

            return
          }

          setGroups(result.data.groups)
          setSkipped(result.data.skipped.length)
          setStatus("ready")
          setLive(
            resultMessage(
              result.data.groups.reduce((total, group) => total + group.results.length, 0),
              result.data.skipped.length,
            ),
          )
        })
        .catch(() => {
          if (sequence.current === current) {
            setStatus("error")
          }
        })
    }, DEBOUNCE_MS)

    return () => {
      clearTimeout(timer)
    }
  }, [query])

  const screens = useMemo(() => screensForApp(app), [app])
  const screen = screens[0] ?? null

  // The AI row: only for a sentence, only with a screen to filter, and cleared
  // whenever the sentence changes.
  useEffect(() => {
    setAi(null)
    setInterpretation(null)
  }, [query])

  const askAi = useCallback(async (): Promise<void> => {
    if (screen === null) {
      return
    }

    const sentence = query.trim()

    if (!looksLikeSentence(sentence)) {
      return
    }

    setAi({ state: "loading" })

    try {
      const result = await interpretSearchAction({ query: sentence, screen: screen.key })

      if (result.ok) {
        setInterpretation({ path: result.path, value: result.interpretation })
        setAi({ state: "ok", chips: result.interpretation.chips })

        return
      }

      setAi({
        state: result.fallback ? "failed" : "limited",
        message: result.error,
      })
    } catch {
      setAi({ state: "failed", message: "I could not turn that into filters, so I searched for it instead" })
    }
  }, [query, screen])

  const sections = useMemo(
    () =>
      buildSections({
        app,
        pathname: pathname ?? "/",
        query,
        groups,
        history,
        now: Date.now(),
      }),
    [app, pathname, query, groups, history],
  )

  const items: PaletteSectionItems = useMemo(
    () =>
      sections.map((section) => ({
        key: section.key,
        label: section.label,
        items: section.items.map<PaletteItem>((item) => ({
          id: item.id,
          title: item.title,
          subtitle: item.subtitle,
          href: item.href,
          icon: iconFor(item.iconKey),
          hint: item.hint,
        })),
      })),
    [sections],
  )

  const select = useCallback(
    (item: PaletteItem): void => {
      const next = recordUse(history, item.id, Date.now())

      setHistory(next)
      writeRecent(browserStorage(), key, next)

      onOpenChange(false)

      if (item.href === null) {
        return
      }

      router.push(item.href)
    },
    [history, key, onOpenChange, router],
  )

  const clearRecent = useCallback((): void => {
    setHistory([])
    writeRecent(browserStorage(), key, [])
    setLive("Recent searches cleared")
  }, [key])

  const showAiResults = useCallback((): void => {
    if (interpretation === null) {
      return
    }

    onOpenChange(false)
    router.push(pathWithParams(interpretation.path, interpretation.value.params))
  }, [interpretation, onOpenChange, router])

  const removeChip = useCallback((chipKey: string): void => {
    setInterpretation((previous) => {
      if (previous === null) {
        return previous
      }

      const params = { ...previous.value.params }
      delete params[chipKey]

      const chips = previous.value.chips.filter((chip) => chip.key !== chipKey)

      if (chips.length === 0) {
        setAi(null)

        return null
      }

      setAi({ state: "ok", chips })

      return { path: previous.path, value: { params, chips } }
    })
  }, [])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className={PALETTE_PANEL_CLASS}
        closeClassName={PALETTE_CLOSE_CLASS}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <PaletteView
          query={query}
          onQueryChange={setQuery}
          onSelect={select}
          sections={items}
          status={status}
          liveMessage={live}
          ai={ai}
          hasRecent={history.length > 0}
          onClearRecent={clearRecent}
          onShowAiResults={showAiResults}
          onRemoveChip={removeChip}
        />
        {screen === null || !looksLikeSentence(query) || ai !== null ? null : (
          <div className="border-t border-border px-3 py-2">
            <button
              type="button"
              onClick={() => void askAi()}
              className="focus-ring inline-flex min-h-control-sm items-center rounded-md px-2 text-small font-medium text-brand-700 hover:underline"
            >
              Ask in plain English
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

type PaletteSectionItems = readonly {
  key: string
  label: string
  items: readonly PaletteItem[]
}[]

export { resultCount }
