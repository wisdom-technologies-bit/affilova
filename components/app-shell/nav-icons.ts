"use client"

// The key-to-icon map for the shell's navigation.
//
// components/app-shell/navigation.ts is read by the server component that draws
// the frame, and its data is handed to the "use client" sidebar and topbar. A
// React component is a function, and React refuses to pass a function across
// that boundary (Sentry AFFILOVA-4), so the navigation names its icon with a
// string key and the map from key to component lives here, on the client side,
// where the icon is actually drawn.
//
// The module is marked "use client" so it cannot be pulled into a server
// component by accident: a server component that imported it and passed one of
// these components to a client component would rebuild the same bug.
//
// The icons themselves come from components/ds/icons, the SSR entry of Phosphor,
// which renders the same markup on both sides. See docs/icons.md.

import {
  ArrowsLeftRight,
  Bank,
  BookOpen,
  ChartLine,
  ChatCircle,
  Coins,
  CreditCard,
  GearSix,
  House,
  LinkSimple,
  Package,
  PencilLine,
  Percent,
  Receipt,
  Shield,
  ShoppingBag,
  SquaresFour,
  Storefront,
  Users,
  type IconComponent,
} from "@/components/ds/icons"

import type { NavIconKey } from "./navigation"

/** Every key a section may name, and the mark it is drawn with. */
export const NAV_ICONS: Record<NavIconKey, IconComponent> = {
  "squares-four": SquaresFour,
  package: Package,
  receipt: Receipt,
  users: Users,
  "chart-line": ChartLine,
  storefront: Storefront,
  "book-open": BookOpen,
  "credit-card": CreditCard,
  "gear-six": GearSix,
  "link-simple": LinkSimple,
  coins: Coins,
  bank: Bank,
  "shopping-bag": ShoppingBag,
  "chat-circle": ChatCircle,
  house: House,
  "arrows-left-right": ArrowsLeftRight,
  percent: Percent,
  shield: Shield,
  "pencil-line": PencilLine,
}
