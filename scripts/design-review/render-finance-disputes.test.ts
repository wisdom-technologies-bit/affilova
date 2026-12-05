import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// The dispute queue, one dispute, and the reconciliation screen, rendered to
// plain HTML for the design review of this pass.
//
// The last pass proved these screens with unit tests only: there was no picture
// of them, so nobody had looked. This file exists so a picture exists. Every
// state is a real prop set on the real component, the stylesheet is the compiled
// one with the fonts inlined, and the sidebar is told which path is open so the
// right item is marked.
//
//   SCREENS=1 pnpm vitest run scripts/design-review/render-finance-disputes.test.ts
//   node scripts/design-review/capture-finance-disputes.mjs
//
// The pages are written to docs/design-review/finance-disputes/html and the
// screenshots to docs/design-review/finance-disputes, four widths each.

const navigation = vi.hoisted(() => ({ pathname: "/transactions" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => navigation.pathname,
  redirect: vi.fn(),
}))

vi.mock("@/lib/admin/finance-actions", () => ({
  decideDisputeAction: vi.fn(),
  listDisputesAction: vi.fn(),
  listLedgerAction: vi.fn(),
  listOrdersAction: vi.fn(),
  listRefundsAction: vi.fn(),
  retryRefundSubmissionAction: vi.fn(),
  setVatPeriodStatusAction: vi.fn(),
  addVatAdjustmentAction: vi.fn(),
}))

vi.mock("@/lib/admin/dispute-actions", () => ({
  abortEvidenceUploadAction: vi.fn(),
  addDisputeEvidenceAction: vi.fn(),
  confirmEvidenceUploadAction: vi.fn(),
  downloadEvidenceAction: vi.fn(),
  downloadEvidenceListAction: vi.fn(),
  getDisputeDetailAction: vi.fn(),
  getDisputeFactsAction: vi.fn(),
  getReconciliationOverviewAction: vi.fn(),
  listDisputeQueueAction: vi.fn(),
  listReconciliationItemsAction: vi.fn(),
  removeDisputeEvidenceAction: vi.fn(),
  resolveReconciliationItemAction: vi.fn(),
  retryEvidenceScanAction: vi.fn(),
  sendDisputeEvidenceAction: vi.fn(),
  setDisputeEvidenceStatusAction: vi.fn(),
  startEvidenceUploadAction: vi.fn(),
}))

import { AppShell } from "@/components/app-shell/app-shell"
import { PageHeader } from "@/components/app-shell/page-header"
import { DisputeDetailView } from "@/components/admin-finance/disputes"
import { ReconciliationItemsView } from "@/components/admin-finance/reconciliation-items"
import { ReconciliationHistory } from "@/components/admin-finance/reconciliation-chart"
import { DisputesView } from "@/components/admin-finance/transactions"
import { Section } from "@/components/admin-finance/ui"
import type {
  DisputeDetail,
  DisputeEvidenceItem,
  DisputeEvidenceLimits,
  DisputeQueue,
  DisputeQueueRow,
  EvidenceFacts,
  ReconciliationItemRow,
  ReconciliationOverview,
} from "@/lib/admin/screen-types"

import { reviewAssertionScript } from "./assertions"
import { copyAssets, fontClass, reviewCss } from "./styles"

// The shell links to every app the account may open, so the public host map has
// to be present while these pages are rendered.
for (const [key, value] of Object.entries({
  NEXT_PUBLIC_APP_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://affilova.example.com",
  NEXT_PUBLIC_HOST_PUBLIC: "affilova.example.com",
  NEXT_PUBLIC_HOST_AFFILIATE: "affiliates.affilova.example.com",
  NEXT_PUBLIC_HOST_MERCHANT: "merchants.affilova.example.com",
  NEXT_PUBLIC_HOST_ACCOUNT: "account.affilova.example.com",
  NEXT_PUBLIC_HOST_ADMIN: "admin.affilova.example.com",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
  NEXT_PUBLIC_COOKIE_DOMAIN: "",
})) {
  process.env[key] = value
}

const OUTPUT = join(process.cwd(), "docs/design-review/finance-disputes/html")

const STYLES = reviewCss()
const FONT_CLASS = fontClass(STYLES)

const SUMMARY = {
  userId: "44444444-4444-4444-8444-444444444401",
  displayName: "Ada Okonkwo",
  email: "ada@example.com",
  roles: [{ role: "admin" as const, status: "active" as const }],
}

/** The clock the review pages are frozen at, so a stalled scan is reproducible. */
const NOW = "2026-12-05T09:00:00.000Z"

function page(children: ReactNode): string {
  return renderToStaticMarkup(
    createElement(AppShell, { app: "admin", roles: ["admin"], user: SUMMARY, children }),
  )
}

function document(title: string, body: string): string {
  return `<!doctype html>
<html lang="en" class="${FONT_CLASS}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style id="review-style">${STYLES}</style>
${reviewAssertionScript()}
</head>
<body class="bg-background text-foreground font-sans antialiased">${body}</body>
</html>`
}

function writeScreen(name: string, title: string, body: string): void {
  const html = document(title, body)
    .replaceAll('src="/brand/', 'src="./brand/')
    .replaceAll('src="/images/', 'src="./images/')

  writeFileSync(join(OUTPUT, `${name}.html`), html)
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

function row(overrides: Partial<DisputeQueueRow> = {}): DisputeQueueRow {
  return {
    id: "d1",
    orderId: "o1",
    orderNumber: "AFV-1043",
    productTitle: "Advanced Excel for Accountants",
    amountKobo: BigInt(1_250_000),
    outcome: "open",
    openedAt: "2026-11-28T09:12:00Z",
    resolvedAt: null,
    providerResolution: null,
    providerResolvedAt: null,
    needsDecision: false,
    maskedEmail: "a***@gmail.com",
    dueAt: "2026-12-06T23:59:00Z",
    providerDisputeId: 3001,
    evidenceStatus: "drafting",
    evidenceSubmittedAt: null,
    ...overrides,
  }
}

const QUEUE: readonly DisputeQueueRow[] = [
  row({ id: "d1", orderNumber: "AFV-1043", dueAt: "2026-12-02T23:59:00Z", needsDecision: true }),
  row({
    id: "d2",
    orderNumber: "AFV-1044",
    productTitle: "Brand Identity Starter Kit",
    amountKobo: BigInt(4_500_000),
    dueAt: "2026-12-05T23:59:00Z",
    evidenceStatus: "submitted",
    evidenceSubmittedAt: "2026-12-04T10:00:00Z",
    providerResolution: "declined",
    providerResolvedAt: "2026-12-04T08:00:00Z",
    needsDecision: true,
  }),
  row({
    id: "d3",
    orderNumber: "AFV-1051",
    productTitle: "Notion Templates for Freelancers",
    amountKobo: BigInt(850_000),
    dueAt: null,
    providerDisputeId: null,
    evidenceStatus: "none",
    maskedEmail: "k***@yahoo.com",
  }),
  row({
    id: "d4",
    orderNumber: "AFV-1052",
    productTitle: "Photography Presets Volume 2",
    amountKobo: BigInt(320_000),
    dueAt: "2026-12-14T23:59:00Z",
    evidenceStatus: "not_required",
  }),
]

function queue(rows: readonly DisputeQueueRow[], counts?: Partial<DisputeQueue["counts"]>): DisputeQueue {
  return {
    rows,
    nextCursor: null,
    counts: {
      all: rows.length,
      needsDecision: rows.filter((entry) => entry.needsDecision).length,
      dueSoon: 1,
      overdue: 1,
      ...counts,
    },
  }
}

function queuePage(initialPage: DisputeQueue): ReactNode {
  return createElement(
    "div",
    null,
    createElement(PageHeader, { title: "Transactions" }),
    createElement(DisputesView, { initialPage, canDecide: true }),
  )
}

// ---------------------------------------------------------------------------
// One dispute
// ---------------------------------------------------------------------------

const LIMITS: DisputeEvidenceLimits = {
  maxItems: 10,
  maxTotalBytes: BigInt(26214400),
  maxFileBytes: BigInt(10485760),
  maxNoteChars: 4000,
}

function evidence(overrides: Partial<DisputeEvidenceItem> = {}): DisputeEvidenceItem {
  return {
    id: "e1",
    kind: "file",
    body: null,
    originalName: "receipt-paystack-1043.pdf",
    contentType: "application/pdf",
    sizeBytes: BigInt(284_160),
    scanStatus: "clean",
    scanDetail: null,
    scanRequestedAt: "2026-12-04T09:20:00Z",
    scannedAt: "2026-12-04T09:21:00Z",
    createdBy: "44444444-4444-4444-8444-444444444401",
    createdAt: "2026-12-04T09:19:00Z",
    ...overrides,
  }
}

const NOTE = evidence({
  id: "e0",
  kind: "note",
  body: "The buyer downloaded the workbook three times on the 26th and again on the 27th, from two addresses.",
  originalName: null,
  contentType: null,
  sizeBytes: null,
  scanStatus: "clean",
  scanRequestedAt: null,
  scannedAt: null,
  createdAt: "2026-12-04T09:10:00Z",
})

function detail(overrides: Partial<DisputeDetail> = {}): DisputeDetail {
  return {
    id: "d1",
    orderId: "o1",
    orderNumber: "AFV-1043",
    amountKobo: BigInt(1_250_000),
    currency: "NGN",
    orderStatus: "disputed",
    buyerEmail: "ada.buyer@example.com",
    maskedEmail: "a***@gmail.com",
    buyerName: "Ada Buyer",
    productTitle: "Advanced Excel for Accountants",
    openedAt: "2026-11-28T09:12:00Z",
    dueAt: "2026-12-02T23:59:00Z",
    outcome: "open",
    resolvedAt: null,
    note: null,
    providerResolution: "declined",
    providerResolvedAt: "2026-12-03T18:00:00Z",
    providerDisputeId: 3001,
    needsDecision: true,
    evidenceStatus: "drafting",
    evidenceSubmittedAt: null,
    evidence: [],
    limits: LIMITS,
    paystackDisputeUrl: "https://dashboard.paystack.com/#/disputes/3001",
    ...overrides,
  }
}

const FACTS: EvidenceFacts = {
  orderNumber: "AFV-1043",
  amountKobo: BigInt(1_250_000),
  currency: "NGN",
  paidAt: "2026-11-26T14:02:00Z",
  productTitle: "Advanced Excel for Accountants",
  productType: "digital_download",
  entitlementCreatedAt: "2026-11-26T14:02:03Z",
  downloads: 4,
  firstDownloadAt: "2026-11-26T14:20:00Z",
  lastDownloadAt: "2026-11-27T08:41:00Z",
  refunds: 0,
  refundedKobo: BigInt(0),
  refundPolicyVersion: "2026-11-01",
  buyerEmail: "ada.buyer@example.com",
  maskedEmail: "a***@gmail.com",
  buyerName: "Ada Buyer",
  disputeId: "d1",
  disputeOpenedAt: "2026-11-28T09:12:00Z",
  dueAt: "2026-12-02T23:59:00Z",
}

function detailPage(value: DisputeDetail): ReactNode {
  return createElement(
    "div",
    null,
    createElement(PageHeader, { title: `Dispute on ${value.orderNumber}` }),
    createElement(DisputeDetailView, {
      detail: value,
      facts: { ...FACTS, orderNumber: value.orderNumber },
      canDecide: true,
      now: NOW,
      viewerId: SUMMARY.userId,
    }),
  )
}

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

function run(
  id: string,
  runDate: string,
  diffKobo: bigint,
  mismatches: number,
  checked = 24,
): ReconciliationOverview["runs"][number] {
  return {
    id,
    runAt: `${runDate}T00:05:00Z`,
    runDate,
    diffKobo,
    transactionsChecked: checked,
    mismatchesFound: mismatches,
  }
}

const RUNS: readonly ReconciliationOverview["runs"][number][] = [
  run("r30", "2026-12-04", BigInt(0), 0),
  run("r29", "2026-12-03", BigInt(-450_000), 2),
  run("r28", "2026-12-02", BigInt(0), 0),
  run("r27", "2026-12-01", BigInt(120_000), 1),
  run("r26", "2026-11-30", BigInt(0), 0),
  run("r25", "2026-11-29", BigInt(0), 0),
  run("r24", "2026-11-28", BigInt(2_400_000), 3),
  run("r23", "2026-11-27", BigInt(0), 0),
  run("r22", "2026-11-26", BigInt(-80_000), 1),
  run("r21", "2026-11-25", BigInt(0), 0),
  run("r20", "2026-11-24", BigInt(0), 0),
  run("r19", "2026-11-23", BigInt(0), 0),
  run("r18", "2026-11-22", BigInt(150_000), 1),
  run("r17", "2026-11-21", BigInt(0), 0),
  run("r16", "2026-11-20", BigInt(0), 0),
  run("r15", "2026-11-19", BigInt(-1_200_000), 2),
  run("r14", "2026-11-18", BigInt(0), 0),
  run("r13", "2026-11-17", BigInt(0), 0),
  run("r12", "2026-11-16", BigInt(0), 0),
  run("r11", "2026-11-15", BigInt(60_000), 1),
  run("r10", "2026-11-14", BigInt(0), 0),
  run("r9", "2026-11-13", BigInt(0), 0),
  run("r8", "2026-11-12", BigInt(0), 0),
  run("r7", "2026-11-11", BigInt(0), 0),
  run("r6", "2026-11-10", BigInt(-40_000), 1),
  run("r5", "2026-11-09", BigInt(0), 0),
  run("r4", "2026-11-08", BigInt(0), 0),
  run("r3", "2026-11-07", BigInt(0), 0),
  run("r2", "2026-11-06", BigInt(0), 0),
  run("r1", "2026-11-05", BigInt(0), 0),
]

function item(overrides: Partial<ReconciliationItemRow> = {}): ReconciliationItemRow {
  return {
    id: "i1",
    runId: "r29",
    runDate: "2026-12-03",
    kind: "paid_at_paystack_not_here",
    reference: "T685312345678901",
    expectedKobo: BigInt(450_000),
    actualKobo: BigInt(0),
    status: "open",
    note: null,
    resolvedAt: null,
    createdAt: "2026-12-03T00:05:00Z",
    orderId: null,
    orderNumber: null,
    ...overrides,
  }
}

const ITEMS: readonly ReconciliationItemRow[] = [
  item(),
  item({
    id: "i2",
    kind: "amount_differs",
    reference: "T685312345678902",
    expectedKobo: BigInt(1_250_000),
    actualKobo: BigInt(1_262_500),
    orderId: "o1",
    orderNumber: "AFV-1043",
  }),
  item({
    id: "i3",
    kind: "duplicate_reference",
    reference: "T685312345678903",
    expectedKobo: BigInt(850_000),
    actualKobo: BigInt(850_000),
    status: "resolved",
    resolvedAt: "2026-12-04T11:00:00Z",
    note: "The buyer was charged once; the second row is the same payment replayed.",
  }),
]

function reconciliationPage(options: {
  overview: ReconciliationOverview
  items?: readonly ReconciliationItemRow[]
  error?: string | null
}): ReactNode {
  return createElement(
    "div",
    null,
    createElement(PageHeader, { title: "Transactions" }),
    createElement(ReconciliationItemsView, {
      initialOverview: options.overview,
      initialItems: { rows: options.items ?? ITEMS, nextCursor: null },
      initialError: options.error ?? null,
    }),
  )
}

function overview(overrides: Partial<ReconciliationOverview> = {}): ReconciliationOverview {
  return {
    latest: RUNS[0],
    runs: RUNS,
    counts: { open: 2, resolved: 1 },
    ...overrides,
  }
}

describe.skipIf(process.env.SCREENS !== "1")("the finance dispute and reconciliation screens", () => {
  it("writes one html file per state", () => {
    mkdirSync(OUTPUT, { recursive: true })
    copyAssets(OUTPUT)

    navigation.pathname = "/transactions"

    // ---- The queue -------------------------------------------------------
    writeScreen("queue-loaded", "Disputes", page(queuePage(queue(QUEUE))))
    writeScreen(
      "queue-due-soon",
      "Disputes, due soon",
      page(queuePage(queue(QUEUE.slice(1, 2), { all: 4, needsDecision: 2, dueSoon: 1, overdue: 1 }))),
    )
    writeScreen(
      "queue-overdue",
      "Disputes, overdue first",
      page(queuePage(queue(QUEUE.slice(0, 1), { all: 4, needsDecision: 2, dueSoon: 1, overdue: 1 }))),
    )
    writeScreen(
      "queue-empty",
      "Disputes, nothing open",
      page(queuePage(queue([], { all: 0, needsDecision: 0, dueSoon: 0, overdue: 0 }))),
    )

    // The loading and error states are the queue's own, driven by its props.
    writeScreen(
      "queue-loading",
      "Disputes, loading",
      page(
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Transactions" }),
          createElement(DisputesView, { initialPage: queue([]), initialLoading: true, canDecide: true }),
        ),
      ),
    )
    writeScreen(
      "queue-error",
      "Disputes, the read failed",
      page(
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Transactions" }),
          createElement(DisputesView, {
            initialPage: queue([]),
            initialError: "The disputes could not be read. Try again.",
            canDecide: true,
          }),
        ),
      ),
    )

    // ---- One dispute -----------------------------------------------------
    writeScreen("detail-no-evidence", "Dispute", page(detailPage(detail())))

    writeScreen(
      "detail-evidence",
      "Dispute, evidence attached",
      page(
        detailPage(
          detail({
            evidence: [
              NOTE,
              evidence({ id: "e1", scanStatus: "clean" }),
              evidence({
                id: "e2",
                originalName: "buyer-messages.png",
                contentType: "image/png",
                sizeBytes: BigInt(486_400),
                scanStatus: "scanning",
                scanRequestedAt: "2026-12-05T08:58:00Z",
                scannedAt: null,
              }),
              evidence({
                id: "e3",
                originalName: "delivery-proof.pdf",
                sizeBytes: BigInt(1_048_576),
                scanStatus: "infected",
                scanDetail: "Eicar-Test-Signature",
                createdAt: "2026-12-04T09:40:00Z",
              }),
            ],
            evidenceStatus: "drafting",
          }),
        ),
      ),
    )

    writeScreen(
      "detail-submitted",
      "Dispute, evidence submitted",
      page(
        detailPage(
          detail({
            evidence: [NOTE, evidence({ id: "e1", scanStatus: "clean" })],
            evidenceStatus: "submitted",
            evidenceSubmittedAt: "2026-12-04T12:00:00Z",
          }),
        ),
      ),
    )

    writeScreen(
      "detail-overdue",
      "Dispute, overdue",
      page(
        detailPage(
          detail({
            dueAt: "2026-12-02T23:59:00Z",
            providerResolution: null,
            providerResolvedAt: null,
            needsDecision: false,
            evidence: [
              evidence({
                id: "e4",
                originalName: "statement-of-account.pdf",
                scanStatus: "error",
                scannedAt: null,
              }),
            ],
          }),
        ),
      ),
    )

    // The remove dialog, over the list it was opened from. A dialog is a portal,
    // so it is rendered into the page as an overlay rather than opened by a
    // click: the review page has no script to click with.
    writeScreen(
      "detail-remove-dialog",
      "Dispute, remove dialog",
      page(
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Dispute on AFV-1043" }),
          createElement(DisputeDetailView, {
            detail: detail({
              evidence: [NOTE, evidence({ id: "e1", scanStatus: "clean" })],
            }),
            facts: FACTS,
            canDecide: true,
            now: NOW,
            viewerId: SUMMARY.userId,
            initialRemoveTarget: "e1",
          }),
        ),
      ),
    )

    // ---- Reconciliation --------------------------------------------------
    navigation.pathname = "/transactions?tab=reconciliation"

    writeScreen("reconciliation-clean", "Reconciliation", page(reconciliationPage({ overview: overview({ runs: RUNS.slice(0, 3).map((entry) => run(entry.id, entry.runDate ?? "2026-12-04", BigInt(0), 0)) }), items: [] })))
    writeScreen("reconciliation-mismatches", "Reconciliation, mismatches", page(reconciliationPage({ overview: overview() })))
    writeScreen(
      "reconciliation-outage",
      "Reconciliation, the job did not run",
      page(
        reconciliationPage({
          overview: overview({ latest: null, runs: [], counts: { open: 2, resolved: 1 } }),
        }),
      ),
    )
    writeScreen(
      "reconciliation-chart",
      "Reconciliation, thirty runs",
      page(
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Transactions" }),
          createElement(Section, {
            title: "The last 30 runs",
            description:
              "The difference each run found, as a chart. The same numbers are in a table behind the button.",
            children: createElement(ReconciliationHistory, { runs: RUNS }),
          }),
        ),
      ),
    )

    // The table alternative, which is the same numbers behind the button.
    writeScreen(
      "reconciliation-table",
      "Reconciliation, as a table",
      page(
        createElement(
          "div",
          null,
          createElement(PageHeader, { title: "Transactions" }),
          createElement(Section, {
            title: "The last 30 runs",
            description:
              "The difference each run found, as a chart. The same numbers are in a table behind the button.",
            children: createElement(ReconciliationHistory, { runs: RUNS, initialAsTable: true }),
          }),
        ),
      ),
    )

    writeScreen(
      "reconciliation-error",
      "Reconciliation, the read failed",
      page(
        reconciliationPage({
          overview: overview({ latest: null, runs: [], counts: { open: 0, resolved: 0 } }),
          items: [],
          error: "The reconciliation could not be read. Try again.",
        }),
      ),
    )

    const written = [
      "queue-loaded",
      "queue-due-soon",
      "queue-overdue",
      "queue-empty",
      "queue-loading",
      "queue-error",
      "detail-no-evidence",
      "detail-evidence",
      "detail-submitted",
      "detail-overdue",
      "detail-remove-dialog",
      "reconciliation-clean",
      "reconciliation-mismatches",
      "reconciliation-outage",
      "reconciliation-chart",
      "reconciliation-table",
      "reconciliation-error",
    ]

    for (const name of written) {
      expect(readFileSyncSafe(join(OUTPUT, `${name}.html`))).toBe(true)
    }
  })
})

function readFileSyncSafe(path: string): boolean {
  try {
    return require("node:fs").statSync(path).size > 1000
  } catch {
    return false
  }
}
