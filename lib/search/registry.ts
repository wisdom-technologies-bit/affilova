import { SHELL_NAVIGATION } from "@/components/app-shell/navigation"

import type { SearchAction, SearchApp, SearchPage } from "./types"

// What the palette can find without asking the server.
//
// Two lists per host: the pages that host already has, and the actions that
// exist today. Both are derived from the shell's own navigation, so a page added
// to the sidebar is in the palette the same day and a page removed from the
// sidebar cannot linger here.
//
// The rule for actions is the brief's: only real ones. "New product" opens the
// page that creates a product, "Request withdrawal" opens the screen that does
// it, "Copy store link" copies the store address, "Open support" goes to the
// support screen. Nothing here pretends to do something the product cannot.

/** The section a page belongs to, for the current-route boost. */
function sectionOf(app: SearchApp, path: string): string {
  return path === "/" ? `${app}:overview` : `${app}:${path.split("/")[1] ?? ""}`
}

function pagesFor(app: SearchApp): readonly SearchPage[] {
  return SHELL_NAVIGATION[app].items.map((item) => ({
    id: `${app}:page:${item.path}`,
    label: item.label,
    href: item.path,
    keywords: `${item.label} ${item.path.replace(/\//g, " ")} ${app}`.toLowerCase(),
    section: sectionOf(app, item.path),
    icon: item.icon,
  }))
}

/** The notification centre, which is a page but deliberately not a sidebar item. */
const NOTIFICATIONS_PAGE: SearchPage = {
  id: "shared:page:/notifications",
  label: "Notifications",
  href: "/notifications",
  keywords: "notifications alerts bell inbox activity",
  section: "shared:notifications",
  icon: "bell",
}

const ACTIONS: Record<SearchApp, readonly SearchAction[]> = {
  merchant: [
    {
      id: "merchant:action:new-product",
      label: "New product",
      href: "/products/new",
      keywords: "new product create add upload sell",
      section: "merchant:products",
      icon: "plus",
      intent: "navigate",
    },
    {
      id: "merchant:action:copy-store-link",
      label: "Copy store link",
      href: null,
      keywords: "copy store link share url",
      section: "merchant:store",
      icon: "link-simple",
      intent: "copy_store_link",
    },
    {
      id: "merchant:action:sales",
      label: "Open sales",
      href: "/sales",
      keywords: "sales orders revenue sold",
      section: "merchant:sales",
      icon: "receipt",
      intent: "navigate",
    },
    {
      id: "merchant:action:withdrawals",
      label: "Payout details",
      href: "/payout-details",
      keywords: "payout bank account money",
      section: "merchant:payout-details",
      icon: "credit-card",
      intent: "navigate",
    },
  ],
  affiliate: [
    {
      id: "affiliate:action:withdrawal",
      label: "Request withdrawal",
      href: "/withdrawals",
      keywords: "withdraw payout money cash out",
      section: "affiliate:withdrawals",
      icon: "bank",
      intent: "navigate",
    },
    {
      id: "affiliate:action:new-link",
      label: "Create a link",
      href: "/marketplace",
      keywords: "new link promote affiliate share",
      section: "affiliate:marketplace",
      icon: "link-simple",
      intent: "navigate",
    },
    {
      id: "affiliate:action:earnings",
      label: "Open earnings",
      href: "/earnings",
      keywords: "earnings commission income money",
      section: "affiliate:earnings",
      icon: "coins",
      intent: "navigate",
    },
    {
      id: "affiliate:action:payout-details",
      label: "Payout details",
      href: "/payout-details",
      keywords: "payout bank account money",
      section: "affiliate:payout-details",
      icon: "credit-card",
      intent: "navigate",
    },
  ],
  account: [
    {
      id: "account:action:receipts",
      label: "Open receipts",
      href: "/receipts",
      keywords: "receipt invoice download proof of payment",
      section: "account:receipts",
      icon: "receipt",
      intent: "navigate",
    },
    {
      id: "account:action:support",
      label: "Open support",
      href: "/support",
      keywords: "support help problem refund question contact",
      section: "account:support",
      icon: "chat-circle",
      intent: "navigate",
    },
    {
      id: "account:action:profile",
      label: "Edit profile",
      href: "/profile",
      keywords: "profile name password account details",
      section: "account:profile",
      icon: "user",
      intent: "navigate",
    },
  ],
  admin: [
    {
      id: "admin:action:withdrawals",
      label: "Review withdrawals",
      href: "/withdrawals",
      keywords: "withdrawals approve payout queue money",
      section: "admin:withdrawals",
      icon: "bank",
      intent: "navigate",
    },
    {
      id: "admin:action:disputes",
      label: "Open disputes",
      href: "/transactions?tab=disputes",
      keywords: "disputes chargeback evidence deadline",
      section: "admin:transactions",
      icon: "flag",
      intent: "navigate",
    },
    {
      id: "admin:action:products",
      label: "Review products",
      href: "/products",
      keywords: "review products approve reject queue",
      section: "admin:products",
      icon: "package",
      intent: "navigate",
    },
    {
      id: "admin:action:vat",
      label: "Open VAT",
      href: "/vat",
      keywords: "vat tax return remit",
      section: "admin:vat",
      icon: "percent",
      intent: "navigate",
    },
    {
      id: "admin:action:users",
      label: "Find a person",
      href: "/users",
      keywords: "users people accounts search",
      section: "admin:users",
      icon: "users",
      intent: "navigate",
    },
  ],
}

/** Every page the palette offers on this host, the notification centre included. */
export function pagesForApp(app: SearchApp): readonly SearchPage[] {
  return [...pagesFor(app), NOTIFICATIONS_PAGE]
}

/** Every action the palette offers on this host. */
export function actionsForApp(app: SearchApp): readonly SearchAction[] {
  return ACTIONS[app]
}
