"use client"

import { useEffect, useId, useRef, useState } from "react"

import {
  ArrowClockwise,
  CheckCircle,
  Clock,
  DownloadSimple,
  Eye,
  FileImage,
  FilePdf,
  FileText,
  Shield,
  ShieldWarning,
  Trash,
  UploadSimple,
} from "@/components/ds/icons"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  abortEvidenceUploadAction,
  confirmEvidenceUploadAction,
  downloadEvidenceAction,
  downloadEvidenceListAction,
  removeDisputeEvidenceAction,
  retryEvidenceScanAction,
  startEvidenceUploadAction,
} from "@/lib/admin/dispute-actions"
import type { DisputeEvidenceItem, DisputeEvidenceLimits } from "@/lib/admin/screen-types"
import {
  EVIDENCE_ACCEPT,
  EVIDENCE_MAX_ITEMS,
  EVIDENCE_RULES_TEXT,
  formatFileSize,
  validateEvidenceFile,
} from "@/lib/disputes/evidence-files"
import { evidenceScanView, isScanInFlight, type EvidenceScanView } from "@/lib/disputes/evidence-scan"
import { formatLagosDateTime } from "@/lib/catalog/format"

import { BUTTON_DANGER, BUTTON_PRIMARY, BUTTON_SECONDARY, StatusTag, type Tone } from "./ui"

// The evidence panel on one dispute.
//
// Three rules shape it:
//   * a file is not evidence until the scanner has cleared it, and the screen
//     says which of the two it is, in words and with an icon, never colour alone;
//   * nothing here moves money, and the sentence about attaching files by hand
//     on the Paystack dashboard says so plainly;
//   * an error never costs a person the rest of their input: each failure is a
//     line above the list, and the drop zone, the list and the buttons stay.

const SCAN_ICONS: Readonly<Record<string, typeof Shield>> = {
  upload: UploadSimple,
  shield: Shield,
  check: CheckCircle,
  alert: ShieldWarning,
  eye: Eye,
  clock: Clock,
}

const TYPE_ICONS: Readonly<Record<string, typeof FilePdf>> = {
  pdf: FilePdf,
  png: FileImage,
  jpg: FileImage,
  jpeg: FileImage,
  webp: FileImage,
  txt: FileText,
}

const SCAN_TONES: Readonly<Record<string, Tone>> = {
  neutral: "neutral",
  progress: "neutral",
  good: "positive",
  danger: "danger",
  warn: "warning",
}

function extensionOf(name: string | null): string {
  if (name === null) {
    return ""
  }

  const dot = name.lastIndexOf(".")

  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
}

function ScanChip({ view }: { view: EvidenceScanView }) {
  const Icon = SCAN_ICONS[view.icon] ?? Shield

  return (
    <StatusTag tone={SCAN_TONES[view.tone] ?? "neutral"}>
      <Icon size="sm" aria-hidden="true" />
      {view.label}
    </StatusTag>
  )
}

/** One row: what the file is, how big, what the scanner said, and who added it. */
function EvidenceRow({
  item,
  view,
  viewerId,
  locked,
  busy,
  onDownload,
  onRetry,
  onRemove,
}: {
  item: DisputeEvidenceItem
  view: EvidenceScanView
  viewerId: string
  locked: boolean
  busy: boolean
  onDownload: (item: DisputeEvidenceItem) => void
  onRetry: (item: DisputeEvidenceItem) => void
  onRemove: (item: DisputeEvidenceItem) => void
}) {
  const isFile = item.kind === "file"
  const extension = extensionOf(item.originalName)
  const TypeIcon = TYPE_ICONS[extension] ?? (isFile ? FileText : FileText)
  const addedBy =
    item.createdBy === null ? "A colleague" : item.createdBy === viewerId ? "You" : "A colleague"

  return (
    <li className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-start gap-2">
          <TypeIcon size="md" aria-hidden="true" className="mt-0.5 shrink-0 text-text-muted" />
          <div className="min-w-0">
            <p className="break-words text-dense font-medium text-foreground">
              {isFile ? (item.originalName ?? "Unnamed file") : item.kind === "note" ? "Note" : "Summary"}
            </p>
            <p className="mt-0.5 text-caption text-text-muted">
              {isFile ? `${formatFileSize(item.sizeBytes)} · ${item.contentType ?? "unknown type"}` : "Text"}
            </p>
          </div>
        </div>
        {isFile ? <ScanChip view={view} /> : null}
      </div>

      {item.body === null ? null : (
        <p className="mt-2 whitespace-pre-wrap break-words text-dense text-text-muted">{item.body}</p>
      )}

      {isFile && view.detail !== null ? (
        <p className={view.tone === "danger" ? "mt-2 text-dense text-danger" : "mt-2 text-dense text-text-muted"}>
          {view.detail}
        </p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-caption text-text-muted">
          Added by {addedBy.toLowerCase()} · {item.createdAt === null ? "no time recorded" : formatLagosDateTime(item.createdAt)}
        </p>
        <div className="flex flex-wrap gap-2">
          {isFile ? (
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => onDownload(item)}
              disabled={busy || !view.canDownload}
              title={view.canDownload ? undefined : "Only a file that is scanned and clean can be downloaded."}
            >
              <DownloadSimple size="sm" aria-hidden="true" />
              Download
            </button>
          ) : null}
          {view.canRetry ? (
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => onRetry(item)}
              disabled={busy}
              title="Ask the scanner to look at this file again"
            >
              <ArrowClockwise size="sm" aria-hidden="true" />
              Retry
            </button>
          ) : null}
          {locked ? null : (
            <button type="button" className={BUTTON_DANGER} onClick={() => onRemove(item)} disabled={busy}>
              <Trash size="sm" aria-hidden="true" />
              Remove
            </button>
          )}
        </div>
      </div>
    </li>
  )
}

export function EvidencePanel({
  disputeId,
  items,
  limits,
  viewerId,
  locked,
  now,
  onChanged,
}: {
  disputeId: string
  items: readonly DisputeEvidenceItem[]
  limits: DisputeEvidenceLimits
  viewerId: string
  /** A submitted or decided dispute keeps its record: no uploads, no removals. */
  locked: boolean
  /** The server's clock, so a stalled scan is computed the same way twice. */
  now: string
  onChanged: () => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const rulesId = useId()
  const liveId = useId()
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [removeTarget, setRemoveTarget] = useState<DisputeEvidenceItem | null>(null)
  const removeOpener = useRef<HTMLButtonElement | null>(null)

  const clock = new Date(now)
  const views = new Map<string, EvidenceScanView>()

  for (const item of items) {
    views.set(
      item.id,
      evidenceScanView({
        kind: item.kind,
        scanStatus: item.scanStatus,
        scanRequestedAt: item.scanRequestedAt,
        scannedAt: item.scannedAt,
        now: clock,
        locked,
      }),
    )
  }

  const scanning = items.some((item) => {
    const view = views.get(item.id)

    return view !== undefined && isScanInFlight(view)
  })

  // While the scanner owes an answer, the panel asks again every five seconds,
  // twelve times. A page left open therefore moves from Scanning to Scanned
  // without a reload, and stops asking when there is nothing to wait for.
  useEffect(() => {
    if (!scanning) {
      return
    }

    let attempts = 0
    const timer = setInterval(() => {
      attempts += 1

      if (attempts > 12) {
        clearInterval(timer)
        return
      }

      void onChanged()
    }, 5000)

    return () => {
      clearInterval(timer)
    }
  }, [scanning, onChanged])

  const files = items.filter((item) => item.kind === "file")
  const usedBytes = files.reduce((total, item) => total + Number(item.sizeBytes ?? 0), 0)
  const remaining = Math.max(0, EVIDENCE_MAX_ITEMS - items.length)

  async function uploadOne(file: File): Promise<boolean> {
    const check = validateEvidenceFile({
      filename: file.name,
      sizeBytes: file.size,
      itemsSoFar: items.length,
      bytesSoFar: usedBytes,
    })

    if (!check.ok) {
      setError(check.message)
      return false
    }

    const started = await startEvidenceUploadAction({
      disputeId,
      filename: file.name,
      sizeBytes: file.size,
    })

    if (!started.ok) {
      setError(started.error)
      return false
    }

    let put: Response

    try {
      put = await fetch(started.data.uploadUrl, {
        method: "PUT",
        body: file,
        headers: { "content-type": started.data.contentType },
      })
    } catch {
      await abortEvidenceUploadAction({ evidenceId: started.data.evidenceId })
      setError(`${file.name} could not be uploaded. Check the connection and try again.`)
      return false
    }

    if (!put.ok) {
      await abortEvidenceUploadAction({ evidenceId: started.data.evidenceId })
      setError(`${file.name} could not be uploaded. Try again.`)
      return false
    }

    const confirmed = await confirmEvidenceUploadAction({ evidenceId: started.data.evidenceId })

    if (!confirmed.ok) {
      setError(`${file.name}: ${confirmed.error}`)
      return false
    }

    return true
  }

  async function upload(files: FileList | readonly File[]): Promise<void> {
    const list = Array.from(files)

    if (list.length === 0) {
      return
    }

    setBusy(true)
    setError(null)

    let uploaded = 0

    for (const [index, file] of list.entries()) {
      setProgress(`Uploading ${file.name}, ${index + 1} of ${list.length}.`)

      const ok = await uploadOne(file)

      if (ok) {
        uploaded += 1
      }
    }

    setBusy(false)
    setProgress(
      uploaded === 0
        ? null
        : `${uploaded === 1 ? "One file is" : `${uploaded} files are`} uploaded and being scanned.`,
    )

    if (uploaded > 0) {
      await onChanged()
    }
  }

  async function download(item: DisputeEvidenceItem): Promise<void> {
    setBusy(true)
    setError(null)

    const result = await downloadEvidenceAction({ evidenceId: item.id })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    // A link that lives for a minute, opened now. The page never holds a
    // permanent URL, and the row only ever held the key on the server.
    window.open(result.data.url, "_blank", "noopener,noreferrer")
    setProgress(`The link for ${result.data.filename} is open and expires in a minute.`)
  }

  async function downloadList(): Promise<void> {
    setBusy(true)
    setError(null)

    const result = await downloadEvidenceListAction({ disputeId })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    const blob = new Blob([result.data.text], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")

    anchor.href = url
    anchor.download = result.data.filename
    anchor.click()
    URL.revokeObjectURL(url)
    setProgress("The list is downloaded.")
  }

  async function retry(item: DisputeEvidenceItem): Promise<void> {
    setBusy(true)
    setError(null)

    const result = await retryEvidenceScanAction({ evidenceId: item.id })

    setBusy(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    setProgress("The scan is queued again.")
    await onChanged()
  }

  async function remove(): Promise<void> {
    if (removeTarget === null) {
      return
    }

    setBusy(true)
    setError(null)

    const result = await removeDisputeEvidenceAction({ evidenceId: removeTarget.id })

    setBusy(false)
    setRemoveTarget(null)
    // Focus goes back to the button that opened the dialog, not to the body.
    removeOpener.current?.focus()

    if (!result.ok) {
      setError(result.error)
      return
    }

    setProgress("The item was removed. The audit trail keeps who removed it and when.")
    await onChanged()
  }

  return (
    <div className="space-y-4">
      <div aria-live="polite" className="space-y-1">
        {error === null ? null : (
          <p role="alert" className="text-dense font-medium text-danger">
            {error}
          </p>
        )}
        {progress === null ? null : <p className="text-dense text-text-muted">{progress}</p>}
      </div>

      {locked ? (
        <p className="text-dense text-text-muted">
          What was sent is a record: the items below cannot be changed or added to.
        </p>
      ) : (
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)

            if (!busy) {
              void upload(event.dataTransfer.files)
            }
          }}
          className={
            dragging
              ? "rounded-md border-2 border-dashed border-brand-500 bg-surface-muted p-4"
              : "rounded-md border-2 border-dashed border-border p-4"
          }
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={EVIDENCE_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const chosen = event.target.files

              if (chosen !== null) {
                void upload(chosen)
              }

              // Cleared so choosing the same file twice is still a change.
              event.target.value = ""
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={BUTTON_SECONDARY}
              aria-describedby={rulesId}
              disabled={busy || remaining === 0}
              onClick={() => inputRef.current?.click()}
            >
              <UploadSimple size="sm" aria-hidden="true" />
              {busy ? "Uploading" : "Choose files"}
            </button>
            <p className="text-dense text-text-muted">
              {remaining === 0
                ? "This dispute holds ten items. Remove one before adding another."
                : `Drag files here, or choose them. ${remaining} ${remaining === 1 ? "place" : "places"} left.`}
            </p>
          </div>
          <p id={rulesId} className="mt-2 text-caption text-text-muted">
            {EVIDENCE_RULES_TEXT} A file cannot be downloaded or sent until the scanner says it is
            clean.
          </p>
          <p id={liveId} className="mt-1 text-caption text-text-muted">
            {formatFileSize(usedBytes)} of {formatFileSize(limits.maxTotalBytes)} used by{" "}
            {files.length} {files.length === 1 ? "file" : "files"}.
          </p>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-md border border-dashed border-border px-4 py-6 text-center">
          <p className="text-dense font-medium text-foreground">Nothing collected yet</p>
          <p className="mt-1 text-dense text-text-muted">
            A note about the order, the generated summary, or a file is what Paystack reads.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const view = views.get(item.id)

            if (view === undefined) {
              return null
            }

            return (
              <EvidenceRow
                key={item.id}
                item={item}
                view={view}
                viewerId={viewerId}
                locked={locked}
                busy={busy}
                onDownload={(target) => {
                  void download(target)
                }}
                onRetry={(target) => {
                  void retry(target)
                }}
                onRemove={(target) => {
                  removeOpener.current = document.activeElement as HTMLButtonElement | null
                  setRemoveTarget(target)
                }}
              />
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON_PRIMARY}
          onClick={() => void downloadList()}
          disabled={busy || files.length === 0}
        >
          Download all as a list
        </button>
      </div>

      <p className="text-dense text-text-muted">
        Files are kept here for the team and attached by hand on the Paystack dashboard.
      </p>

      <Dialog open={removeTarget !== null} onOpenChange={(open) => (open ? undefined : setRemoveTarget(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove this item?</DialogTitle>
            <DialogDescription>
              {removeTarget === null
                ? ""
                : `${removeTarget.originalName ?? "This item"} leaves the dispute and is deleted from storage. The audit trail records who removed it and when. Nothing already sent to Paystack is affected.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON_DANGER}
              onClick={() => void remove()}
              disabled={busy}
            >
              {busy ? "Removing" : "Remove it"}
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => {
                setRemoveTarget(null)
                removeOpener.current?.focus()
              }}
            >
              Keep it
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
