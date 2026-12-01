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
//
// The icon is named by a key, never by the component itself. This module is read
// by the server component that draws the shell and its data is handed to two
// "use client" components, so every value here has to cross that boundary, and a
// React component (a function) cannot: React refuses the render with "Functions
// cannot be passed directly to Client Components" (Sentry AFFILOVA-4). A key is
// a string, so it travels. The key-to-icon map lives in ./nav-icons.ts, which
// only the client components import, and components/app-shell/nav-boundary.test.ts
// fails if a component type comes back into this file.

export type ShellApp = "affiliate" | "merchant" | "account" | "admin"

/** The icon a section is drawn with, as a string. See ./nav-icons.ts. */
export type NavIconKey =
  | "squares-four"
  | "package"
  | "receipt"
  | "users"
  | "chart-line"
  | "storefront"
  | "book-open"
  | "credit-card"
  | "gear-six"
  | "link-simple"
  | "coins"
  | "bank"
  | "shopping-bag"
  | "chat-circle"
  | "house"
  | "arrows-left-right"
  | "percent"
  | "shield"
  | "pencil-line"

export type NavItem = {
  label: string
  /** Relative to the app's host, which is where the shell is served. */
  path: string
  /** A 20px mark beside the label, by key. Decorative: the label carries the meaning. */
  icon: NavIconKey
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
      { label: "Overview", path: "/", icon: "squares-four" },
      { label: "Products", path: "/products", icon: "package" },
      { label: "Sales", path: "/sales", icon: "receipt" },
      { label: "Affiliates", path: "/affiliates", icon: "users" },
      { label: "Analytics", path: "/analytics", icon: "chart-line" },
      { label: "Store", path: "/store", icon: "storefront" },
      { label: "Resources", path: "/resources", icon: "book-open" },
      { label: "Payout details", path: "/payout-details", icon: "credit-card" },
      { label: "Settings", path: "/settings", icon: "gear-six" },
    ],
  },
  affiliate: {
    app: "affiliate",
    label: "Affiliate",
    items: [
      { label: "Overview", path: "/", icon: "squares-four" },
      { label: "Marketplace", path: "/marketplace", icon: "storefront" },
      { label: "My links", path: "/my-links", icon: "link-simple" },
      { label: "Earnings", path: "/earnings", icon: "coins" },
      { label: "Analytics", path: "/analytics", icon: "chart-line" },
      { label: "Withdrawals", path: "/withdrawals", icon: "bank" },
      { label: "Resources", path: "/resources", icon: "book-open" },
      { label: "Payout details", path: "/payout-details", icon: "credit-card" },
      { label: "Settings", path: "/settings", icon: "gear-six" },
    ],
  },
  account: {
    app: "account",
    label: "Account",
    items: [
      { label: "Purchases", path: "/", icon: "shopping-bag" },
      { label: "Receipts", path: "/receipts", icon: "receipt" },
      { label: "Support", path: "/support", icon: "chat-circle" },
      { label: "Profile", path: "/profile", icon: "house" },
    ],
  },
  admin: {
    app: "admin",
    label: "Admin",
    items: [
      { label: "Overview", path: "/", icon: "squares-four" },
      { label: "Finance", path: "/finance", icon: "chart-line" },
      { label: "Users", path: "/users", icon: "users" },
      { label: "Products", path: "/products", icon: "package" },
      { label: "Withdrawals", path: "/withdrawals", icon: "bank" },
      { label: "Transactions", path: "/transactions", icon: "arrows-left-right" },
      { label: "VAT", path: "/vat", icon: "percent" },
      { label: "Support", path: "/support", icon: "chat-circle" },
      { label: "Security", path: "/security", icon: "shield" },
      { label: "Blog", path: "/blog", icon: "pencil-line" },
      { label: "Settings", path: "/settings", icon: "gear-six" },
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
