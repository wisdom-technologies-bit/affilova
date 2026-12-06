"use client"

import {
  ArrowCounterClockwise,
  Bank,
  ChartLine,
  ChatCircle,
  CheckCircle,
  Clock,
  CurrencyNgn,
  Flag,
  Package,
  Percent,
  Receipt,
  ShieldWarning,
  UserPlus,
  Warning,
  XCircle,
  type IconComponent,
} from "@/components/ds/icons"
import type { NotificationIconKey, NotificationTint } from "@/lib/notifications/catalog"
import { cn } from "@/lib/utils"

// The disc beside a notification: one tinted circle with one mark in it.
//
// The mark is a string key in the catalogue and is resolved here, on the client,
// because a component cannot cross the server-to-client boundary. The tint is the
// second signal after the word, never the only one: every row already says what
// happened in its title, and the unread state has its own dot and its own
// visually hidden word.
//
// Sizes are the icon tokens (16px inside a 32px disc), so a mark is never 14px on
// one screen and 18px on the next.

const ICONS: Record<NotificationIconKey, IconComponent> = {
  receipt: Receipt,
  package: Package,
  "check-circle": CheckCircle,
  "x-circle": XCircle,
  "arrow-counter-clockwise": ArrowCounterClockwise,
  currency: CurrencyNgn,
  bank: Bank,
  warning: Warning,
  "shield-warning": ShieldWarning,
  "user-plus": UserPlus,
  "chart-line": ChartLine,
  percent: Percent,
  "chat-circle": ChatCircle,
  flag: Flag,
  clock: Clock,
}

const TINTS: Record<NotificationTint, string> = {
  green: "bg-tint-green-bg text-tint-green-fg",
  amber: "bg-tint-amber-bg text-tint-amber-fg",
  blue: "bg-tint-blue-bg text-tint-blue-fg",
  violet: "bg-tint-violet-bg text-tint-violet-fg",
  neutral: "bg-tint-neutral-bg text-tint-neutral-fg",
  rose: "bg-tint-rose-bg text-tint-rose-fg",
}

export function NotificationIcon({
  icon,
  tint,
  className,
}: {
  icon: NotificationIconKey
  tint: NotificationTint
  className?: string
}) {
  const Icon = ICONS[icon]

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
        TINTS[tint],
        className,
      )}
    >
      <Icon size="sm" />
    </span>
  )
}
