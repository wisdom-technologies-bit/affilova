import {
  Archive,
  Prohibit,
  CheckCircle,
  CircleDashed,
  ProhibitInset,
  Clock,
  ArrowCounterClockwise,
  type IconComponent,
} from "@/components/ds/icons"

import { cn } from "@/lib/utils"

// A status, as a word and an icon.
//
// The rule the whole product keeps: a status is never told by colour alone.
// Every badge here draws an icon and a label, so it reads in greyscale, in a
// screenshot, in a screen reader and to a person with colour blindness. The tone
// only changes the border and the pale background.
//
// The mapping is typed. A screen declares the statuses it can show as a
// Record<Status, StatusDescriptor>, so adding a status to a union without giving
// it a word and an icon is a type error rather than a grey pill that says
// nothing.
//
// The colour comes from the tint tokens (--tint-<hue>-bg and --tint-<hue>-fg),
// not from an alpha on a saturated hue, so the surface a chip sits on and the
// word on it are a measured pair rather than a guess.

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info" | "violet"

/** What one status looks like: a tone, a word and an icon. */
export interface StatusDescriptor {
  /** The tone. Colour is the third signal, after the icon and the word. */
  tone: StatusTone
  /** The word a person reads. Sentence case, short: "Paid", "On hold". */
  label: string
  /** The icon. Decorative: the label carries the meaning. */
  icon: IconComponent
  /** A sentence explaining the status, for a title attribute or a doc row. */
  description?: string
}

/** Every status a screen can show, mapped to what it looks like. */
export type StatusMap<Status extends string> = Readonly<Record<Status, StatusDescriptor>>

// Each tone is a tint pair: the pale surface a chip sits on, and the foreground
// measured on it at 4.5:1 or better (lib/design/contrast.test.ts). The edge is
// the same foreground at 25%, so the chip has a boundary without a shadow.
//
// Danger keeps the semantic danger pair rather than a sixth tint: red is the one
// colour the product reserves for something that failed, and the pair is
// measured like every other one.
const TONE_CLASS: Record<StatusTone, string> = {
  neutral: "border-tint-neutral-fg/25 bg-tint-neutral-bg text-tint-neutral-fg",
  success: "border-tint-green-fg/25 bg-tint-green-bg text-tint-green-fg",
  warning: "border-tint-amber-fg/25 bg-tint-amber-bg text-tint-amber-fg",
  danger: "border-danger/25 bg-danger-subtle text-danger",
  info: "border-tint-blue-fg/25 bg-tint-blue-bg text-tint-blue-fg",
  violet: "border-tint-violet-fg/25 bg-tint-violet-bg text-tint-violet-fg",
}

/** The descriptor used when a stored status is not in the map. */
export const UNKNOWN_STATUS: StatusDescriptor = {
  tone: "neutral",
  label: "Unknown",
  icon: CircleDashed,
  description: "A status this screen does not recognise.",
}

export interface StatusBadgeProps<Status extends string> {
  /** The stored status. */
  status: Status | string
  /** The mapping the screen declared for its own statuses. */
  map: StatusMap<Status>
  /** Overrides the label from the map, when the screen has a longer word. */
  label?: string
  /** Renders the pill in the small size, for a table row. */
  size?: "sm" | "md"
  className?: string
}

function descriptorFor<Status extends string>(
  status: Status | string,
  map: StatusMap<Status>,
): StatusDescriptor {
  const entries = Object.entries(map) as [string, StatusDescriptor][]
  const found = entries.find(([key]) => key === status)

  return found === undefined ? UNKNOWN_STATUS : found[1]
}

export function StatusBadge<Status extends string>({
  status,
  map,
  label,
  size = "sm",
  className,
}: StatusBadgeProps<Status>) {
  const descriptor = descriptorFor(status, map)
  const Icon = descriptor.icon

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-medium",
        size === "sm" ? "px-2 py-0.5 text-caption" : "px-2.5 py-1 text-small",
        TONE_CLASS[descriptor.tone],
        className,
      )}
      title={descriptor.description}
    >
      <Icon aria-hidden="true" size="sm" className="shrink-0" />
      {label ?? descriptor.label}
    </span>
  )
}

// The icons the built-in maps use, re-exported so a screen can build its own map
// without importing the icon module twice.
export const STATUS_ICONS = {
  complete: CheckCircle,
  pending: Clock,
  stopped: ProhibitInset,
  blocked: Prohibit,
  reversed: ArrowCounterClockwise,
  archived: Archive,
  unknown: CircleDashed,
} as const
