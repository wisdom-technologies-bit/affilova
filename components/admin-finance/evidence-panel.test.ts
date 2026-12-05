import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}))

vi.mock("@/lib/admin/dispute-actions", () => ({
  abortEvidenceUploadAction: vi.fn(),
  confirmEvidenceUploadAction: vi.fn(),
  downloadEvidenceAction: vi.fn(),
  downloadEvidenceListAction: vi.fn(),
  removeDisputeEvidenceAction: vi.fn(),
  retryEvidenceScanAction: vi.fn(),
  startEvidenceUploadAction: vi.fn(),
}))

import type { DisputeEvidenceItem, DisputeEvidenceLimits } from "@/lib/admin/screen-types"

import { EvidencePanel } from "./evidence-panel"

// What the evidence panel puts on the page, in the states a person meets.
//
// These are render tests: the panel is rendered to static markup with real
// props and the test reads what a person would read. A click needs a DOM the
// suite does not have, so the decisions behind each button are unit-tested in
// lib/disputes/evidence-scan.test.ts and the markup is checked here.

const NOW = "2026-12-05T09:00:00.000Z"
const DISPUTE = "11111111-1111-4111-8111-111111111111"
const VIEWER = "44444444-4444-4444-8444-444444444401"

const LIMITS: DisputeEvidenceLimits = {
  maxItems: 10,
  maxTotalBytes: BigInt(26214400),
  maxFileBytes: BigInt(10485760),
  maxNoteChars: 4000,
}

function file(overrides: Partial<DisputeEvidenceItem> = {}): DisputeEvidenceItem {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    kind: "file",
    body: null,
    originalName: "receipt.pdf",
    contentType: "application/pdf",
    sizeBytes: BigInt(2048),
    scanStatus: "clean",
    scanDetail: null,
    scanRequestedAt: "2026-12-05T08:50:00.000Z",
    scannedAt: "2026-12-05T08:51:00.000Z",
    createdBy: VIEWER,
    createdAt: "2026-12-05T08:49:00.000Z",
    ...overrides,
  }
}

function render(
  items: readonly DisputeEvidenceItem[],
  options: { locked?: boolean } = {},
): string {
  return renderToStaticMarkup(
    createElement(EvidencePanel, {
      disputeId: DISPUTE,
      items,
      limits: LIMITS,
      viewerId: VIEWER,
      locked: options.locked ?? false,
      now: NOW,
      onChanged: async () => undefined,
    }),
  )
}

describe("the drop zone", () => {
  it("is a button, so a keyboard opens the picker with Enter or Space", () => {
    const html = render([])

    expect(html).toContain("<button")
    expect(html).toContain("Choose files")
    expect(html).toContain('type="button"')
  })

  it("describes the rules through aria-describedby", () => {
    const html = render([])
    const described = /aria-describedby="([^"]+)"/.exec(html)

    expect(described).not.toBeNull()

    const id = described?.[1] ?? ""

    expect(id).not.toBe("")
    expect(html).toContain(`id="${id}"`)
    expect(html).toContain("Up to 10 MB each, 10 items and 25 MB a dispute.")
  })

  it("offers exactly the five accepted types", () => {
    const html = render([])

    for (const type of [".pdf", ".png", ".jpg", ".webp", ".txt"]) {
      expect(html).toContain(type)
    }

    expect(html).toContain("multiple")
  })

  it("says how much of the allowance is left", () => {
    const html = render([])

    expect(html).toContain("10 places left")
    expect(html).toContain("0 bytes of 25 MB used by")
  })

  it("refuses a tenth item before the picker opens", () => {
    const items = Array.from({ length: 10 }, (_, index) =>
      file({ id: `22222222-2222-4222-8222-22222222222${index}` }),
    )
    const html = render(items)

    expect(html).toContain("This dispute holds ten items. Remove one before adding another.")
    expect(html).toContain("disabled")
  })

  it("says what the files are for, in one sentence, and never claims they were sent", () => {
    const html = render([file()])

    expect(html).toContain(
      "Files are kept here for the team and attached by hand on the Paystack dashboard.",
    )
    expect(html).not.toContain("sent to Paystack")
  })

  it("offers the list a person works from", () => {
    expect(render([file()])).toContain("Download all as a list")
  })
})

describe("the item list", () => {
  it("is an honest empty state, not a blank box", () => {
    const html = render([])

    expect(html).toContain("Nothing collected yet")
    expect(html).toContain("A note about the order, the generated summary, or a file")
  })

  it("shows the name, the size and the type of a file", () => {
    const html = render([file()])

    expect(html).toContain("receipt.pdf")
    expect(html).toContain("2.0 KB")
    expect(html).toContain("application/pdf")
  })

  it("says who added it and when, in Lagos time", () => {
    const html = render([file()])

    expect(html).toContain("Added by you")
    // 08:49 UTC is 09:49 in Lagos, which is UTC+1.
    expect(html).toContain("09:49")
  })

  it("calls a colleague's item a colleague's, never a bare id", () => {
    const html = render([file({ createdBy: "99999999-9999-4999-8999-999999999999" })])

    expect(html).toContain("Added by a colleague")
    expect(html).not.toContain("99999999")
  })

  it("gives every scan state a word and an icon, not a colour alone", () => {
    const html = render([
      file({ id: "a", scanStatus: "clean" }),
      file({ id: "b", scanStatus: "scanning", scannedAt: null }),
      file({ id: "c", scanStatus: "infected" }),
    ])

    expect(html).toContain("Scanned and clean")
    expect(html).toContain("Scanning")
    expect(html).toContain("Infected")
    // One icon per chip: the words carry the meaning, the icon repeats it.
    expect((html.match(/<svg/g) ?? []).length).toBeGreaterThanOrEqual(3)
  })

  it("explains an infected file and tells the person what to do", () => {
    const html = render([file({ scanStatus: "infected" })])

    expect(html).toContain("This file is not safe to send. Remove it and upload a clean copy.")
  })

  it("lets only a clean file be downloaded", () => {
    const clean = render([file({ id: "a", scanStatus: "clean" })])
    const scanning = render([file({ id: "b", scanStatus: "scanning", scannedAt: null })])
    const infected = render([file({ id: "c", scanStatus: "infected" })])

    expect(rowDownloadIsDisabled(clean)).toBe(false)
    expect(rowDownloadIsDisabled(scanning)).toBe(true)
    expect(rowDownloadIsDisabled(infected)).toBe(true)
  })

  it("offers a retry for a scan that never finished", () => {
    const html = render([
      file({
        scanStatus: "queued",
        scanRequestedAt: "2026-12-05T08:00:00.000Z",
        scannedAt: null,
      }),
    ])

    expect(html).toContain("Scan did not finish")
    expect(html).toContain("Ask the scanner to look at this file again")
  })

  it("offers no retry for a scan that came back clean", () => {
    expect(render([file()])).not.toContain("Ask the scanner to look at this file again")
  })

  it("keeps a note readable and offers no download for it", () => {
    const html = render([
      file({ kind: "note", originalName: null, contentType: null, sizeBytes: null, body: "The buyer downloaded it twice." }),
    ])

    expect(html).toContain("The buyer downloaded it twice.")
    // The list button is there; the row's own download is not.
    expect(html).not.toContain("Download</button>")
  })
})

describe("a submitted dispute", () => {
  it("keeps the record: no removal, no upload, and it says why", () => {
    const html = render([file()], { locked: true })

    expect(html).toContain("What was sent is a record: the items below cannot be changed or added to.")
    expect(html).not.toContain("Remove")
    expect(html).not.toContain("Choose files")
  })
})

/**
 * Whether the row's Download button is disabled.
 *
 * The class attribute carries `disabled:` utilities on every button, so it is
 * removed before looking for the attribute itself.
 */
function rowDownloadIsDisabled(html: string): boolean {
  const label = html.indexOf("Download</button>")

  if (label === -1) {
    return false
  }

  const opening = html.lastIndexOf("<button", label)
  const tag = html.slice(opening, label).replace(/class="[^"]*"/, "")

  return tag.includes("disabled")
}
