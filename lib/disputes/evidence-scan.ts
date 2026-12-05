/**
 * What a person sees about one evidence file's scan, and what they may do with
 * it. Every word on the screen for a scan state comes from here, so the chip,
 * the row, the download guard and the tests cannot disagree.
 *
 * The stalled state is computed from `scan_requested_at` against the clock the
 * screen passes in, not from a server round trip: a page left open when the
 * sweep dies still tells the truth, and a test can move the clock.
 */

/** How long a scan may sit unanswered before a person is told it did not finish. */
export const EVIDENCE_SCAN_STALL_MINUTES = 15

export type EvidenceScanState =
  | "pending"
  | "not_scanned"
  | "queued"
  | "scanning"
  | "clean"
  | "infected"
  | "rejected"
  | "needs_review"
  | "error"
  | "stalled"

export type EvidenceScanTone = "neutral" | "progress" | "good" | "danger" | "warn"

export type EvidenceScanView = {
  state: EvidenceScanState
  /** The chip's words. Sentence case, no full stop. */
  label: string
  tone: EvidenceScanTone
  /** A string key, not a component: icons never cross the server boundary. */
  icon: string
  /** One sentence under the row when the state needs explaining. */
  detail: string | null
  /** Only a clean file may be downloaded or sent. */
  canDownload: boolean
  /** A scan that never finished, or failed, can be asked for again. */
  canRetry: boolean
}

const VIEWS: Readonly<Record<EvidenceScanState, Omit<EvidenceScanView, "state" | "detail">>> = {
  pending: {
    label: "Uploading",
    tone: "progress",
    icon: "upload",
    canDownload: false,
    canRetry: false,
  },
  not_scanned: {
    label: "Scanning",
    tone: "progress",
    icon: "shield",
    canDownload: false,
    canRetry: false,
  },
  queued: {
    label: "Scanning",
    tone: "progress",
    icon: "shield",
    canDownload: false,
    canRetry: false,
  },
  scanning: {
    label: "Scanning",
    tone: "progress",
    icon: "shield",
    canDownload: false,
    canRetry: false,
  },
  clean: {
    label: "Scanned and clean",
    tone: "good",
    icon: "check",
    canDownload: true,
    canRetry: false,
  },
  infected: {
    label: "Infected",
    tone: "danger",
    icon: "alert",
    canDownload: false,
    canRetry: false,
  },
  rejected: {
    label: "Not accepted",
    tone: "danger",
    icon: "alert",
    canDownload: false,
    canRetry: false,
  },
  needs_review: {
    label: "Needs a check",
    tone: "warn",
    icon: "eye",
    canDownload: false,
    canRetry: false,
  },
  error: {
    label: "The scan failed",
    tone: "danger",
    icon: "alert",
    canDownload: false,
    canRetry: true,
  },
  stalled: {
    label: "Scan did not finish",
    tone: "warn",
    icon: "clock",
    canDownload: false,
    canRetry: true,
  },
}

/** States that mean "the scanner has not answered yet". */
const IN_FLIGHT: readonly string[] = ["not_scanned", "queued", "scanning"]

function minutesBetween(iso: string, now: Date): number {
  const then = Date.parse(iso)

  if (!Number.isFinite(then)) {
    return 0
  }

  return (now.getTime() - then) / 60000
}

/**
 * The scan state of one item.
 *
 * A note or a summary has no bytes and no scanner, so it is clean by
 * construction and carries no chip of its own.
 */
export function evidenceScanView(input: {
  kind: string
  scanStatus: string
  scanRequestedAt: string | null
  scannedAt: string | null
  now: Date
  /** A submitted dispute keeps its record: no retry is offered. */
  locked?: boolean
}): EvidenceScanView {
  if (input.kind !== "file") {
    // A note or a summary has no bytes, so there is nothing to scan, nothing to
    // download and nothing to retry. It is clean by construction.
    return { ...VIEWS.clean, state: "clean", detail: null, canDownload: false }
  }

  const known = input.scanStatus in VIEWS ? (input.scanStatus as EvidenceScanState) : "not_scanned"

  // A scan in flight past the window is a scan that did not finish. The clock
  // starts at the request, not at the upload: a file that waited a day for its
  // first scan is not stalled before the scan was ever asked for.
  if (IN_FLIGHT.includes(known) && input.scanRequestedAt !== null) {
    if (minutesBetween(input.scanRequestedAt, input.now) >= EVIDENCE_SCAN_STALL_MINUTES) {
      return {
        ...VIEWS.stalled,
        state: "stalled",
        detail: "The scan did not come back. Try it again, or remove the file and upload it again.",
        canRetry: input.locked !== true,
      }
    }
  }

  const view = VIEWS[known]
  const detail =
    known === "infected"
      ? "This file is not safe to send. Remove it and upload a clean copy."
      : known === "rejected"
        ? "The scanner would not read this file. Remove it and upload it again as PDF, PNG, JPG, WEBP or TXT."
        : known === "needs_review"
          ? "A person needs to look at this file before it is sent."
          : known === "error"
            ? "The scanner could not finish. Try it again."
            : known === "clean" && input.scannedAt === null
              ? null
              : null

  return {
    ...view,
    state: known,
    detail,
    canRetry: view.canRetry && input.locked !== true,
  }
}

/** True while the scanner still owes an answer. */
export function isScanInFlight(view: EvidenceScanView): boolean {
  return IN_FLIGHT.includes(view.state)
}

/** The states that may never be downloaded or attached, in words for a summary. */
export function scanStateWords(state: EvidenceScanState): string {
  return VIEWS[state].label
}
