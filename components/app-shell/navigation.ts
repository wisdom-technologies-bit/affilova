// The four signed-in apps, their sections and the paths those sections are
// served at.
//
// The paths are the ones a visitor sees. On an app host the middleware has
// already rewritten the request to /hosts/<app><path>, so a link to "/products"
// stays "/products" in the address bar and resolves to the merchant shell.
//
// Every section carries an icon, because a 44px row with a 20px mark beside a
// word is scanned faster than a column of words alone. The icon is decorative:
// the word is the label, and the current section is marked with aria-current and
// a filled weight, not with colour on its own.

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
  Percent,
  Receipt,
  Shield,
  ShoppingBag,
  SquaresFour,
  Storefront,
  Users,
  PencilLine,
  type IconComponent,
} from "@/components/ds/icons"

export type ShellApp = "affiliate" | "merchant" | "account" | "admin"

export type NavItem = {
  label: string
  /** Relative to the app's host, which is where the shell is served. */
  path: string
  /** A 20px mark beside the label. Decorative: the label carries the meaning. */
  icon: IconComponent
}

export type ShellNavigation = {
  app: ShellApp
  label: string
  items: readonly NavItem[]
}

export const SHELL_NAVIGATION: Record<ShellApp, ShellNavigation> = {
  merchant: {
    app: "merchant",
    label: "Merchant",
    items: [
      { label: "Overview", path: "/", icon: SquaresFour },
      { label: "Products", path: "/products", icon: Package },
      { label: "Sales", path: "/sales", icon: Receipt },
      { label: "Affiliates", path: "/affiliates", icon: Users },
      { label: "Analytics", path: "/analytics", icon: ChartLine },
      { label: "Store", path: "/store", icon: Storefront },
      { label: "Resources", path: "/resources", icon: BookOpen },
      { label: "Payout details", path: "/payout-details", icon: CreditCard },
      { label: "Settings", path: "/settings", icon: GearSix },
    ],
  },
  affiliate: {
    app: "affiliate",
    label: "Affiliate",
    items: [
      { label: "Overview", path: "/", icon: SquaresFour },
      { label: "Marketplace", path: "/marketplace", icon: Storefront },
      { label: "My links", path: "/my-links", icon: LinkSimple },
      { label: "Earnings", path: "/earnings", icon: Coins },
      { label: "Analytics", path: "/analytics", icon: ChartLine },
      { label: "Withdrawals", path: "/withdrawals", icon: Bank },
      { label: "Resources", path: "/resources", icon: BookOpen },
      { label: "Payout details", path: "/payout-details", icon: CreditCard },
      { label: "Settings", path: "/settings", icon: GearSix },
    ],
  },
  account: {
    app: "account",
    label: "Account",
    items: [
      { label: "Purchases", path: "/", icon: ShoppingBag },
      { label: "Receipts", path: "/receipts", icon: Receipt },
      { label: "Support", path: "/support", icon: ChatCircle },
      { label: "Profile", path: "/profile", icon: House },
    ],
  },
  admin: {
    app: "admin",
    label: "Admin",
    items: [
      { label: "Overview", path: "/", icon: SquaresFour },
      { label: "Finance", path: "/finance", icon: ChartLine },
      { label: "Users", path: "/users", icon: Users },
      { label: "Products", path: "/products", icon: Package },
      { label: "Withdrawals", path: "/withdrawals", icon: Bank },
      { label: "Transactions", path: "/transactions", icon: ArrowsLeftRight },
      { label: "VAT", path: "/vat", icon: Percent },
      { label: "Support", path: "/support", icon: ChatCircle },
      { label: "Security", path: "/security", icon: Shield },
      { label: "Blog", path: "/blog", icon: PencilLine },
      { label: "Settings", path: "/settings", icon: GearSix },
    ],
  },
}

export const HOSTS_PREFIX = "/hosts"

/**
 * A pathname with the internal shell prefix removed, for deciding which nav
 * item is the current one.
 *
 * The middleware rewrites "/products" to "/hosts/merchant/products" but leaves
 * the address bar alone, so the server renders the internal path while the
 * browser reports the visible one. Both become "/products" here, which keeps
 * the server and client markup identical.
 */
export function shellPath(pathname: string | null, app: ShellApp): string {
  if (pathname === null || pathname === "") {
    return "/"
  }

  const prefix = `${HOSTS_PREFIX}/${app}`
  const withoutPrefix = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname
  const trimmed = withoutPrefix.replace(/\/+$/, "")

  return trimmed === "" ? "/" : trimmed
}
