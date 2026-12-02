"use client"

import { useState } from "react"

import { Package } from "@/components/ds/icons"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { requestAccessAction } from "@/lib/affiliate/actions"
import type { MarketplaceItem } from "@/lib/affiliate/read-types"

// Ask a vendor for permission to promote one product.
//
// The header names the product and shows its cover, because a dialog that says
// "Request access" and nothing else makes a person check which product they
// pressed. The note is optional and limited to the 500 characters the database
// accepts, and its helper line sits under the field where a person looks after
// typing. A request is idempotent in the database, so pressing twice cannot
// create two rows; the screen says the request is in rather than pretending it
// was approved.
//
// Radix owns the dialog's behaviour and this file does not reimplement it: focus
// is trapped inside, Escape closes, and focus returns to the button that opened
// it.

const PRIMARY =
  "focus-ring inline-flex min-h-control-md items-center justify-center rounded-control bg-brand-600 px-4 text-dense font-medium text-background transition-colors duration-150 hover:bg-brand-700 disabled:opacity-60"
const SECONDARY =
  "focus-ring inline-flex min-h-control-md items-center justify-center rounded-control border border-border-control bg-background px-4 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted disabled:opacity-60"

/** The product a dialog is about: its cover, its title and who sells it. */
export function DialogProduct({
  title,
  vendorName,
  coverUrl,
}: {
  title: string
  vendorName: string
  coverUrl: string | null
}) {
  return (
    <div className="mt-3 flex min-w-0 items-center gap-3 rounded-lg border border-border bg-surface-subtle p-2.5">
      {coverUrl === null ? (
        <span
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-tint-neutral-bg text-tint-neutral-fg"
        >
          <Package size="md" />
        </span>
      ) : (
        <img
          src={coverUrl}
          alt=""
          width={48}
          height={48}
          loading="lazy"
          decoding="async"
          className="h-12 w-12 shrink-0 rounded-lg object-cover"
        />
      )}

      <span className="min-w-0">
        <span className="block truncate text-dense font-medium text-foreground">{title}</span>
        <span className="block truncate text-caption text-text-muted">{vendorName}</span>
      </span>
    </div>
  )
}

export function AccessRequestDialog({
  item,
  coverUrl = null,
  onClose,
  onRequested,
}: {
  item: MarketplaceItem | null
  /** The cover the marketplace already resolved for this product. */
  coverUrl?: string | null
  onClose: () => void
  onRequested: (productId: string) => void
}) {
  const [note, setNote] = useState("")
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  function close(): void {
    if (working) {
      return
    }

    setNote("")
    setError(null)
    setSent(false)
    onClose()
  }

  async function submit(): Promise<void> {
    if (item === null || working) {
      return
    }

    setWorking(true)
    setError(null)

    const result = await requestAccessAction({
      productId: item.productId,
      note: note.trim() === "" ? undefined : note.trim(),
    })

    if (result.ok) {
      setSent(true)
      onRequested(item.productId)
    } else {
      setError(result.error)
    }

    setWorking(false)
  }

  return (
    <Dialog open={item !== null} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request access</DialogTitle>
          <DialogDescription>
            {item === null
              ? ""
              : `Ask ${item.vendorName} for permission to promote ${item.title}. They decide, and you will see their answer here.`}
          </DialogDescription>

          {item === null ? null : (
            <DialogProduct
              title={item.title}
              vendorName={item.vendorName}
              coverUrl={coverUrl}
            />
          )}
        </DialogHeader>

        {sent ? (
          <div className="space-y-4">
            <p role="status" className="text-dense text-foreground">
              Your request has been sent. You can create a link once the vendor approves it.
            </p>
            <div className="flex justify-end">
              <button type="button" onClick={close} className={SECONDARY}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label htmlFor="access-note" className="block text-small font-medium text-foreground">
                Add a note{" "}
                <span className="font-normal text-text-muted">(optional)</span>
              </label>
              <textarea
                id="access-note"
                value={note}
                onChange={(event) => setNote(event.target.value.slice(0, 500))}
                maxLength={500}
                rows={4}
                aria-describedby="access-note-help"
                className="focus-ring mt-1.5 w-full rounded-control border border-border-control bg-background px-3 py-2 text-dense text-foreground"
              />
              <p id="access-note-help" className="mt-1.5 text-small text-text-subtle">
                Say where you would promote it. Keep it under 500 characters.
              </p>
            </div>

            {error === null ? null : (
              <p role="alert" className="rounded-control border border-danger/40 bg-danger-subtle px-3 py-2 text-small text-danger">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={close} disabled={working} className={SECONDARY}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  void submit()
                }}
                disabled={working}
                className={PRIMARY}
              >
                {working ? "Sending…" : "Send request"}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
