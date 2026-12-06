// Every route the app answers, and how it is protected.
//
// This file is the single place a new route has to be declared. The inventory
// test walks app/ and fails when a route on disk is missing here, or when an
// entry here no longer exists, so "I forgot to think about authorization" is a
// red test rather than a review comment.
//
// The guard evidence is a literal that must appear in the file: the shared auth
// helper, the signature check, or the cron-secret check. It is deliberately a
// substring of the real call rather than a parsed import graph, because the
// point is to fail loudly when a guard is deleted, and a substring does that
// without depending on how the file is written.

/** How a route decides who may call it. */
export type RouteClass =
  /** Anyone, signed in or not. Must carry no private data. */
  | "public"
  /** Called by a provider, authenticated by a signature over the body. */
  | "webhook-signed"
  /** Called by a scheduler, authenticated by a shared secret header. */
  | "cron-secret"
  /** Requires a session, optionally only for some roles. */
  | "signed-in"
  /** Requires a session, a staff role and a second factor. */
  | "staff"

export interface RouteEntry {
  /** Path from the repository root. */
  file: string
  /** The HTTP methods the file exports. */
  methods: readonly string[]
  routeClass: RouteClass
  /** Literals that must appear in the file for the guard to count as present. */
  guardEvidence: readonly string[]
  /** For signed-in and staff routes: the roles that may reach it. */
  roles?: readonly string[]
  /** Why this classification is right, in one line. */
  note: string
}

/**
 * The role names the app uses. Kept here so a typo in a manifest entry is a
 * type error rather than a silent mismatch.
 */
export const APP_ROLES = [
  "customer",
  "affiliate",
  "vendor",
  "support",
  "moderator",
  "finance",
  "admin",
] as const

export type AppRoleName = (typeof APP_ROLES)[number]

const STAFF_ROLES: readonly AppRoleName[] = ["support", "moderator", "finance", "admin"]

export const ROUTES: readonly RouteEntry[] = [
  {
    file: "app/api/health/route.ts",
    methods: ["GET"],
    routeClass: "public",
    guardEvidence: [],
    note: "Liveness only. The body is {ok, db} and never carries an error or a row.",
  },
  {
    file: "app/api/csp-report/route.ts",
    methods: ["POST"],
    routeClass: "public",
    guardEvidence: ["rateLimit"],
    note: "Browsers post here with no credentials; rate limited, body never echoed.",
  },
  {
    file: "app/api/paystack/webhook/route.ts",
    methods: ["POST"],
    routeClass: "webhook-signed",
    guardEvidence: ["verifyWebhookSignature"],
    note: "Paystack's delivery endpoint, authenticated by the HMAC over the raw body.",
  },
  {
    file: "app/api/brevo/webhook/[token]/route.ts",
    methods: ["POST"],
    routeClass: "webhook-signed",
    guardEvidence: ["timingSafeEqual"],
    note: "Brevo documents no signature, so the secret path token is the credential.",
  },
  {
    file: "app/api/paystack/transfer-approval/[token]/route.ts",
    methods: ["POST"],
    routeClass: "webhook-signed",
    guardEvidence: ["timingSafeEqual"],
    note: "Paystack sends no signature here; the secret path token is the credential.",
  },
  {
    file: "app/api/internal/scan-result/route.ts",
    methods: ["POST"],
    routeClass: "webhook-signed",
    guardEvidence: ["verifyCallback"],
    note: "The scanner's callback, authenticated by an HMAC over the body.",
  },
  {
    file: "app/api/cron/[job]/route.ts",
    methods: ["GET", "POST"],
    routeClass: "cron-secret",
    guardEvidence: ["isValidCronSecret"],
    note: "The scheduler's endpoint; a wrong or missing Authorization header is refused.",
  },
  {
    file: "app/hosts/admin/exports/vat/route.ts",
    methods: ["GET"],
    routeClass: "staff",
    guardEvidence: ["getAuthUser", "vat:manage", "staffAal2RouteGuard"],
    roles: STAFF_ROLES,
    note: "401 with no session, 403 without vat:manage, 403 without a second factor.",
  },
  {
    file: "app/auth/callback/route.ts",
    methods: ["GET"],
    routeClass: "public",
    guardEvidence: ["exchangeCodeForSession"],
    note: "The OAuth code exchange; the code itself is the credential.",
  },
  {
    file: "app/auth/confirm/route.ts",
    methods: ["GET"],
    routeClass: "public",
    guardEvidence: ["verifyOtp"],
    note: "The email token exchange; the token hash is the credential.",
  },
  {
    file: "app/r/[code]/route.ts",
    methods: ["GET"],
    routeClass: "public",
    guardEvidence: ["handleClick", "rateLimit"],
    note: "A tracked affiliate link. Public by design; records a click and redirects.",
  },
]

export interface HostPageEntry {
  /** Path from the repository root. */
  file: string
  /** Which host tree the page belongs to. */
  host: "account" | "affiliate" | "merchant" | "admin"
  routeClass: RouteClass
  roles: readonly AppRoleName[]
  /** The layout that guards this page. */
  guardFile: string
  /** Literals that must appear in the guard file. */
  guardEvidence: readonly string[]
}

const ACCOUNT_GUARD = "app/hosts/account/layout.tsx"
const AFFILIATE_GUARD = "app/hosts/affiliate/layout.tsx"
const MERCHANT_GUARD = "app/hosts/merchant/layout.tsx"
const ADMIN_GUARD = "app/hosts/admin/layout.tsx"

/** Every page under app/hosts, which is only ever reached through its layout. */
export const HOST_PAGES: readonly HostPageEntry[] = [
  "app/hosts/account/page.tsx",
  "app/hosts/account/profile/page.tsx",
  "app/hosts/account/purchases/[orderId]/page.tsx",
  "app/hosts/account/receipts/page.tsx",
  "app/hosts/account/receipts/[orderId]/page.tsx",
  "app/hosts/account/support/page.tsx",
  "app/hosts/account/notifications/page.tsx",
].map((file) => ({
  file,
  host: "account" as const,
  routeClass: "signed-in" as const,
  roles: ["customer", "affiliate", "vendor", "support", "moderator", "finance", "admin"],
  guardFile: ACCOUNT_GUARD,
  guardEvidence: ["requireUser"],
}))

export const AFFILIATE_PAGES: readonly HostPageEntry[] = [
  "app/hosts/affiliate/page.tsx",
  "app/hosts/affiliate/analytics/page.tsx",
  "app/hosts/affiliate/earnings/page.tsx",
  "app/hosts/affiliate/marketplace/page.tsx",
  "app/hosts/affiliate/my-links/page.tsx",
  "app/hosts/affiliate/payout-details/page.tsx",
  "app/hosts/affiliate/resources/page.tsx",
  "app/hosts/affiliate/settings/page.tsx",
  "app/hosts/affiliate/withdrawals/page.tsx",
  "app/hosts/affiliate/notifications/page.tsx",
].map((file) => ({
  file,
  host: "affiliate" as const,
  routeClass: "signed-in" as const,
  roles: ["affiliate", "admin"],
  guardFile: AFFILIATE_GUARD,
  guardEvidence: ["requirePermission", "area:affiliate"],
}))

export const MERCHANT_PAGES: readonly HostPageEntry[] = [
  "app/hosts/merchant/page.tsx",
  "app/hosts/merchant/affiliates/page.tsx",
  "app/hosts/merchant/analytics/page.tsx",
  "app/hosts/merchant/payout-details/page.tsx",
  "app/hosts/merchant/products/page.tsx",
  "app/hosts/merchant/products/[id]/page.tsx",
  "app/hosts/merchant/products/new/page.tsx",
  "app/hosts/merchant/resources/page.tsx",
  "app/hosts/merchant/sales/page.tsx",
  "app/hosts/merchant/settings/page.tsx",
  "app/hosts/merchant/store/page.tsx",
  "app/hosts/merchant/notifications/page.tsx",
].map((file) => ({
  file,
  host: "merchant" as const,
  routeClass: "signed-in" as const,
  roles: ["vendor", "admin"],
  guardFile: MERCHANT_GUARD,
  guardEvidence: ["requirePermission", "area:merchant"],
}))

export const ADMIN_PAGES: readonly HostPageEntry[] = [
  "app/hosts/admin/page.tsx",
  "app/hosts/admin/blog/page.tsx",
  "app/hosts/admin/design/page.tsx",
  "app/hosts/admin/design/emails/page.tsx",
  "app/hosts/admin/finance/page.tsx",
  "app/hosts/admin/products/page.tsx",
  "app/hosts/admin/products/[id]/page.tsx",
  "app/hosts/admin/security/page.tsx",
  "app/hosts/admin/settings/page.tsx",
  "app/hosts/admin/support/page.tsx",
  "app/hosts/admin/transactions/page.tsx",
  "app/hosts/admin/transactions/disputes/[disputeId]/page.tsx",
  "app/hosts/admin/transactions/orders/[orderId]/page.tsx",
  "app/hosts/admin/users/page.tsx",
  "app/hosts/admin/users/[id]/page.tsx",
  "app/hosts/admin/vat/page.tsx",
  "app/hosts/admin/vat/[period]/page.tsx",
  "app/hosts/admin/withdrawals/page.tsx",
  "app/hosts/admin/notifications/page.tsx",
].map((file) => ({
  file,
  host: "admin" as const,
  routeClass: "staff" as const,
  roles: STAFF_ROLES,
  guardFile: ADMIN_GUARD,
  guardEvidence: ["requirePermission", "area:admin", "requireStaffAal2"],
}))

/** Every host page, in one list. */
export const ALL_HOST_PAGES: readonly HostPageEntry[] = [
  ...HOST_PAGES,
  ...AFFILIATE_PAGES,
  ...MERCHANT_PAGES,
  ...ADMIN_PAGES,
]

/**
 * The public pages that must answer 200 with no session. The smoke test uses
 * this list, and the inventory test uses it to prove the pages are still there.
 */
export const PUBLIC_PAGES: readonly string[] = [
  "app/page.tsx",
  "app/pricing/page.tsx",
  "app/for-vendors/page.tsx",
  "app/for-affiliates/page.tsx",
  "app/how-it-works/page.tsx",
  "app/marketplace/page.tsx",
]
