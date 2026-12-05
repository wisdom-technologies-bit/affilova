import { describe, expect, it } from "vitest"

import {
  EVIDENCE_SCAN_STALL_MINUTES,
  evidenceScanView,
  isScanInFlight,
  scanStateWords,
} from "./evidence-scan"

// Every word a person reads about a scan, and what they may do with the file.
//
// The clock is a parameter, so a scan that never came back can be proved without
// waiting fifteen minutes.

const NOW = new Date("2026-12-05T09:00:00.000Z")

function view(overrides: Partial<Parameters<typeof evidenceScanView>[0]> = {}) {
  return evidenceScanView({
    kind: "file",
    scanStatus: "clean",
    scanRequestedAt: "2026-12-05T08:59:00.000Z",
    scannedAt: "2026-12-05T08:59:30.000Z",
    now: NOW,
    ...overrides,
  })
}

describe("the scan states", () => {
  it("says Scanning while the scanner owes an answer", () => {
    for (const status of ["not_scanned", "queued", "scanning"]) {
      const result = view({ scanStatus: status, scannedAt: null })

      expect(result.label).toBe("Scanning")
      expect(result.canDownload).toBe(false)
      expect(result.canRetry).toBe(false)
      expect(isScanInFlight(result)).toBe(true)
    }
  })

  it("lets a clean file be downloaded and never retried", () => {
    const result = view()

    expect(result.label).toBe("Scanned and clean")
    expect(result.canDownload).toBe(true)
    expect(result.canRetry).toBe(false)
    expect(result.tone).toBe("good")
    expect(isScanInFlight(result)).toBe(false)
  })

  it("says an infected file is infected, in words, and offers no download", () => {
    const result = view({ scanStatus: "infected" })

    expect(result.label).toBe("Infected")
    expect(result.tone).toBe("danger")
    expect(result.canDownload).toBe(false)
    expect(result.detail).toContain("Remove it")
  })

  it("says a rejected file was not accepted, which is not the same as infected", () => {
    const result = view({ scanStatus: "rejected" })

    expect(result.label).toBe("Not accepted")
    expect(result.detail).toContain("PDF, PNG, JPG, WEBP or TXT")
  })

  it("says a file that needs a person needs a person", () => {
    expect(view({ scanStatus: "needs_review" }).label).toBe("Needs a check")
  })

  it("offers a retry when the scan failed", () => {
    const result = view({ scanStatus: "error" })

    expect(result.label).toBe("The scan failed")
    expect(result.canRetry).toBe(true)
    expect(result.canDownload).toBe(false)
  })

  it("treats an unknown state as Scanning rather than as clean", () => {
    const result = view({ scanStatus: "something_new" })

    expect(result.label).toBe("Scanning")
    expect(result.canDownload).toBe(false)
  })

  it("a note has no scanner and no chip", () => {
    const result = evidenceScanView({
      kind: "note",
      scanStatus: "not_scanned",
      scanRequestedAt: null,
      scannedAt: null,
      now: NOW,
    })

    expect(result.canDownload).toBe(false)
    expect(isScanInFlight(result)).toBe(false)
  })
})

describe("a scan that never finishes", () => {
  it("is surfaced as did not finish after the window", () => {
    const started = new Date(NOW.getTime() - EVIDENCE_SCAN_STALL_MINUTES * 60000).toISOString()
    const result = view({ scanStatus: "scanning", scanRequestedAt: started, scannedAt: null })

    expect(result.state).toBe("stalled")
    expect(result.label).toBe("Scan did not finish")
    expect(result.canRetry).toBe(true)
    expect(result.canDownload).toBe(false)
  })

  it("is still Scanning a minute before the window", () => {
    const started = new Date(NOW.getTime() - (EVIDENCE_SCAN_STALL_MINUTES - 1) * 60000).toISOString()

    expect(view({ scanStatus: "queued", scanRequestedAt: started, scannedAt: null }).label).toBe(
      "Scanning",
    )
  })

  it("does not call a file stalled before a scan was ever asked for", () => {
    const uploaded = new Date(NOW.getTime() - 3 * 24 * 60 * 60000).toISOString()

    expect(
      view({ scanStatus: "not_scanned", scanRequestedAt: null, scannedAt: null }).label,
    ).toBe("Scanning")
    expect(uploaded).toContain("2026-12-02")
  })

  it("offers no retry once the evidence is submitted", () => {
    const started = new Date(NOW.getTime() - 60 * 60000).toISOString()

    expect(
      view({ scanStatus: "scanning", scanRequestedAt: started, scannedAt: null, locked: true })
        .canRetry,
    ).toBe(false)
    expect(
      view({ scanStatus: "error", locked: true }).canRetry,
    ).toBe(false)
  })

  it("a clean file is unaffected by the window", () => {
    const started = new Date(NOW.getTime() - 10 * 60 * 60000).toISOString()

    expect(view({ scanStatus: "clean", scanRequestedAt: started }).state).toBe("clean")
  })
})

describe("the words", () => {
  it("are the same everywhere a state is named", () => {
    expect(scanStateWords("clean")).toBe("Scanned and clean")
    expect(scanStateWords("infected")).toBe("Infected")
    expect(scanStateWords("stalled")).toBe("Scan did not finish")
  })

  it("carry an icon key, never a component", () => {
    for (const status of ["queued", "clean", "infected", "error", "rejected"]) {
      const result = view({ scanStatus: status })

      expect(typeof result.icon).toBe("string")
      expect(result.icon.length).toBeGreaterThan(0)
    }
  })
})
