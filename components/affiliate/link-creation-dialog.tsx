"use client"

import { useState } from "react"

import { CopyButton } from "@/components/affiliate/copy-button"
import { DialogProduct } from "@/components/affiliate/access-request-dialog"
import { QrDialog } from "@/components/affiliate/qr-dialog"
import { ShareLinks } from "@/components/affiliate/share-links"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { createLinkAction } from "@/lib/affiliate/actions"
import { shortLinkUrl } from "@/lib/affiliate/links"
import type { MarketplaceItem } from "@/lib/affiliate/read-types"

// Create a tracked link for one product, then show it.
//
// The alias is validated as it is typed, with the same rule the database
// enforces, so a typo is caught before the request. The label is the affiliate's
// own name for the link. After the link exists, the dialog stays open and shows
// the short link with copy, QR and share, because that is the moment the
// affiliate wants it.
//
// Both fields are labelled, and the line that explains each one sits under the
// control, where a person looks after typing rather than before. Nothing about
// the request changed: the same action, the same two optional values, the same
// 60 and 40 character limits, and the same alias rule checked as it is typed.

const ALIAS = /^[a-z0-9][a-z0-9-]{2,38}[a-z0-9]$/

const ALIAS_HINT = "4 to 40 lowercase letters, numbers or hyphens, starting and ending with a letter or number."

type Created = { linkId: string; code: string; alias: string | null }

const PRIMARY =
  "focus-ring inline-flex min-h-control-md items-center justify-center rounded-control bg-brand-600 px-4 text-dense font-medium text-background transition-colors duration-150 hover:bg-brand-700 disabled:opacity-60"
const SECONDARY =
  "focus-ring inline-flex min-h-control-md items-center justify-center rounded-control border border-border-control bg-background px-4 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted disabled:opacity-60"
const INPUT =
  "focus-ring min-h-control-md w-full rounded-control border border-border-control bg-background px-3 text-dense text-foreground"

export function LinkCreationDialog({
  item,
  coverUrl = null,
  onClose,
}: {
  item: MarketplaceItem | null
  /** The cover the marketplace already resolved for this product. */
  coverUrl?: string | null
  onClose: () => void
}) {
  const [label, setLabel] = useState("")
  const [alias, setAlias] = useState("")
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Created | null>(null)

  const aliasProblem = alias.trim() !== "" && !ALIAS.test(alias.trim())
  const url = created === null ? "" : shortLinkUrl(created.alias ?? created.code)

  function close(): void {
    if (working) {
      return
    }

    setLabel("")
    setAlias("")
    setError(null)
    setCreated(null)
    onClose()
  }

  async function submit(): Promise<void> {
    if (item === null || working || aliasProblem) {
      return
    }

    setWorking(true)
    setError(null)

    const result = await createLinkAction({
      productId: item.productId,
      label: label.trim() === "" ? undefined : label.trim(),
      alias: alias.trim() === "" ? undefined : alias.trim(),
    })

    if (result.ok) {
      setCreated({ linkId: result.linkId, code: result.code, alias: result.alias })
    } else {
      setError(result.error)
    }

    setWorking(false)
  }

  return (
    <Dialog open={item !== null} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Get a link</DialogTitle>
          <DialogDescription>
            {item === null
              ? ""
              : `Create a tracked link for ${item.title}. Every click it records is counted for you.`}
          </DialogDescription>

          {item === null ? null : (
            <DialogProduct title={item.title} vendorName={item.vendorName} coverUrl={coverUrl} />
          )}
        </DialogHeader>

        {created === null ? (
          <div className="space-y-4">
            <div>
              <label htmlFor="link-label" className="block text-small font-medium text-foreground">
                Name this link{" "}
                <span className="font-normal text-text-muted">(optional)</span>
              </label>
              <input
                id="link-label"
                value={label}
                onChange={(event) => setLabel(event.target.value.slice(0, 60))}
                maxLength={60}
                aria-describedby="link-label-help"
                className={`${INPUT} mt-1.5`}
              />
              <p id="link-label-help" className="mt-1.5 text-small text-text-subtle">
                For you only, to tell two links for the same product apart.
              </p>
            </div>

            <div>
              <label htmlFor="link-alias" className="block text-small font-medium text-foreground">
                Custom short name{" "}
                <span className="font-normal text-text-muted">(optional)</span>
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <span aria-hidden="true" className="text-dense text-text-muted">
                  /r/
                </span>
                <input
                  id="link-alias"
                  value={alias}
                  onChange={(event) => setAlias(event.target.value.toLowerCase().slice(0, 40))}
                  maxLength={40}
                  aria-describedby="link-alias-hint"
                  aria-invalid={aliasProblem}
                  className={INPUT}
                />
              </div>
              <p id="link-alias-hint" className="mt-1.5 text-small text-text-subtle">
                {ALIAS_HINT}
              </p>
              {aliasProblem ? (
                <p role="alert" className="mt-1.5 text-small text-danger">
                  That short name is not allowed yet. {ALIAS_HINT}
                </p>
              ) : null}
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
                disabled={working || aliasProblem}
                className={PRIMARY}
              >
                {working ? "Creating…" : "Create link"}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p role="status" className="text-dense text-foreground">
              Your link is ready. It works straight away.
            </p>

            <p className="break-all rounded-control border border-border bg-surface-subtle px-3 py-2 font-mono text-small text-foreground">
              {url}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={url} label="Copy link" />
              <QrDialog linkId={created.linkId} url={url} title={item?.title ?? "Affiliate link"} />
            </div>

            <div>
              <p className="mb-2 text-caption font-medium text-text-muted">Share</p>
              <ShareLinks url={url} title={item?.title ?? "Affiliate link"} />
            </div>

            <div className="flex justify-end">
              <button type="button" onClick={close} className={SECONDARY}>
                Done
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
