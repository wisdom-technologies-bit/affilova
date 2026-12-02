"use client"

import { QrCode } from "@/components/ds/icons"
import { useState } from "react"

import { CopyButton } from "@/components/affiliate/copy-button"
import { ShareLinks } from "@/components/affiliate/share-links"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { getLinkQrAction } from "@/lib/affiliate/read-actions"
import { isSafeQrSvg } from "@/lib/affiliate/qr"
import { TOKENS } from "@/lib/design/tokens"

// The QR code for one link, made on the server for that link only.
//
// There is no public QR endpoint: the server action checks that the signed-in
// affiliate owns the link and returns the SVG as a string. This dialog renders
// that string inline, on a white tile with a 24px quiet zone all round it,
// because a scanner needs the margin and the tile is what makes the code read as
// one object rather than as a pattern floating in the panel. It offers the code
// as an SVG file or as a PNG drawn from the same SVG on a canvas, and the link
// itself below the tile.

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")

  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

const SECONDARY =
  "focus-ring inline-flex min-h-control-md items-center rounded-control border border-border-control bg-background px-3 text-small font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted disabled:opacity-50"

export function QrDialog({
  linkId,
  url,
  title,
  triggerLabel = "QR code",
  iconOnly = false,
}: {
  linkId: string
  url: string
  title: string
  /** The word, or the accessible name when `iconOnly` is set. */
  triggerLabel?: string
  /** Draws the trigger as a 44px icon button for a row of actions. */
  iconOnly?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle")
  const [svg, setSvg] = useState<string>("")
  const [error, setError] = useState<string>("")

  async function load(): Promise<void> {
    if (state === "loading" || state === "ready") {
      return
    }

    setState("loading")
    setError("")

    const result = await getLinkQrAction({ linkId })

    if (result.ok && isSafeQrSvg(result.data.svg)) {
      setSvg(result.data.svg)
      setState("ready")
      return
    }

    setError(result.ok ? "The QR code could not be drawn." : result.error)
    setState("error")
  }

  function downloadSvg(): void {
    downloadBlob(new Blob([svg], { type: "image/svg+xml" }), "affiliate-link.svg")
  }

  function downloadPng(): void {
    const image = new Image()

    image.onload = () => {
      const canvas = document.createElement("canvas")

      canvas.width = 1024
      canvas.height = 1024

      const context = canvas.getContext("2d")

      if (context === null) {
        setError("This browser could not draw the PNG.")
        return
      }

      context.fillStyle = TOKENS.background.hex
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)

      canvas.toBlob((blob) => {
        if (blob !== null) {
          downloadBlob(blob, "affiliate-link.png")
        }
      }, "image/png")
    }

    image.onerror = () => setError("This browser could not draw the PNG.")
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)

        if (next) {
          void load()
        }
      }}
    >
      {iconOnly ? (
        <DialogTrigger
          aria-label={triggerLabel}
          className="focus-ring inline-flex h-control-md w-control-md items-center justify-center rounded-control text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-foreground"
        >
          <QrCode aria-hidden="true" size="md" />
        </DialogTrigger>
      ) : (
        <DialogTrigger className={SECONDARY}>
          <QrCode aria-hidden="true" size="sm" className="mr-1.5" />
          {triggerLabel}
        </DialogTrigger>
      )}

      <DialogContent>
        <DialogHeader>
          <DialogTitle>QR code</DialogTitle>
          <DialogDescription>
            Scan this to open the link. It points at {url}.
          </DialogDescription>
        </DialogHeader>

        {/* A white tile with a 24px quiet zone: the margin a scanner needs, and
            the reason the code reads as one object. */}
        <div className="flex min-h-[304px] items-center justify-center rounded-lg border border-border bg-background p-6">
          {state === "loading" || state === "idle" ? (
            <p role="status" className="text-dense text-text-muted">
              Drawing the QR code…
            </p>
          ) : null}

          {state === "error" ? (
            <p role="alert" className="text-dense text-danger">
              {error}
            </p>
          ) : null}

          {state === "ready" ? (
            <div
              className="h-64 w-64 [&>svg]:h-full [&>svg]:w-full"
              // The string was produced by the QR library and checked by
              // isSafeQrSvg: no script, no foreignObject, no event attribute.
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : null}
        </div>

        <p className="break-all rounded-control border border-border bg-surface-subtle px-3 py-2 font-mono text-small text-foreground">
          {url}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <CopyButton value={url} label="Copy link" />
          <button type="button" onClick={downloadSvg} disabled={state !== "ready"} className={SECONDARY}>
            Download SVG
          </button>
          <button type="button" onClick={downloadPng} disabled={state !== "ready"} className={SECONDARY}>
            Download PNG
          </button>
        </div>

        <div>
          <p className="mb-2 text-caption font-medium text-text-muted">Share</p>
          <ShareLinks url={url} title={title} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
