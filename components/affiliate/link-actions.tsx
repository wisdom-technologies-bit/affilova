"use client"

import {
  Archive,
  DotsThree,
  LinkSimple,
  ShareNetwork,
} from "@/components/ds/icons"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { CopyButton } from "@/components/affiliate/copy-button"
import { QrDialog } from "@/components/affiliate/qr-dialog"
import { ShareLinks } from "@/components/affiliate/share-links"
import { ConfirmDialog } from "@/components/ds/confirm-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { archiveLinkAction } from "@/lib/affiliate/actions"
import type { LinkStat } from "@/lib/affiliate/read-types"

// What an affiliate can do with one link: show its QR, share it, add campaign
// parameters, or archive it.
//
// The three things a person does most are on the row as 44px icon buttons, each
// with its own accessible name; the fourth, archiving, sits behind one overflow
// menu so a destructive action is never the easiest thing to hit by accident.
// There are four actions and the rule is three on the row plus an overflow, so
// the row stays calm whatever a later pass adds.
//
// Archiving asks first and says what it costs: the link stops recording clicks
// and cannot be brought back, though the clicks it already recorded stay in the
// reports. A link that is already archived offers nothing.

const ICON_BUTTON =
  "focus-ring inline-flex h-control-md w-control-md items-center justify-center rounded-control text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-foreground"

const FIELD_CARD = "rounded-lg border border-border bg-surface-subtle p-3"

export function LinkActions({ link, url }: { link: LinkStat; url: string }) {
  const router = useRouter()
  const [shareOpen, setShareOpen] = useState(false)
  const [parametersOpen, setParametersOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const title = link.label === null ? link.productTitle : `${link.label} · ${link.productTitle}`

  async function archive(): Promise<void> {
    setArchiving(true)
    setError(null)

    const result = await archiveLinkAction({ linkId: link.linkId })

    setArchiving(false)

    if (result.ok) {
      setArchiveOpen(false)
      router.refresh()
      return
    }

    setError(result.error)
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <QrDialog
        linkId={link.linkId}
        url={url}
        title={title}
        triggerLabel={`QR code for ${link.productTitle}`}
        iconOnly
      />

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogTrigger aria-label={`Share ${link.productTitle}`} className={ICON_BUTTON}>
          <ShareNetwork aria-hidden="true" size="md" />
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share this link</DialogTitle>
            <DialogDescription>{title}</DialogDescription>
          </DialogHeader>
          <p className="break-all rounded-control border border-border bg-surface-subtle px-3 py-2 font-mono text-small text-foreground">
            {url}
          </p>
          <CopyButton value={url} label="Copy link" />
          <ShareLinks url={url} title={title} />
        </DialogContent>
      </Dialog>

      <Dialog open={parametersOpen} onOpenChange={setParametersOpen}>
        <DialogTrigger
          aria-label={`Campaign parameters for ${link.productTitle}`}
          className={ICON_BUTTON}
        >
          <LinkSimple aria-hidden="true" size="md" />
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tag a campaign</DialogTitle>
            <DialogDescription>
              Add s1, s2 and s3 to the link and the click records them. Use them to tell your
              campaigns apart: the Analytics page breaks the numbers down by s1.
            </DialogDescription>
          </DialogHeader>

          <ul className="space-y-3">
            {[
              { key: "s1", example: "instagram", meaning: "the channel, for example instagram" },
              { key: "s2", example: "story", meaning: "the placement, for example story" },
              { key: "s3", example: "launch-week", meaning: "the campaign, for example launch-week" },
            ].map((row) => {
              const exampleUrl = `${url}?${row.key}=${row.example}`

              return (
                <li key={row.key} className={FIELD_CARD}>
                  <p className="text-caption font-medium text-text-muted">
                    {row.key}: {row.meaning}
                  </p>
                  <p className="mt-1 break-all font-mono text-small text-foreground">{exampleUrl}</p>
                  <div className="mt-2">
                    <CopyButton value={exampleUrl} label={`Copy ${row.key} example`} />
                  </div>
                </li>
              )
            })}
          </ul>

          <p className="text-small text-text-subtle">
            Values are up to 60 characters. Leave one out and that column reads Not set.
          </p>
        </DialogContent>
      </Dialog>

      {link.status === "active" ? (
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={`More actions for ${link.productTitle}`} className={ICON_BUTTON}>
            <DotsThree aria-hidden="true" size="md" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem className="gap-2" onSelect={() => setArchiveOpen(true)}>
              <Archive aria-hidden="true" size="sm" />
              Archive link
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={(next) => {
          if (!archiving) {
            setArchiveOpen(next)
          }
        }}
        title="Archive this link?"
        consequence="It stops recording clicks straight away and cannot be brought back. The clicks and orders it already recorded stay in your reports."
        confirmLabel="Archive link"
        tone="danger"
        pending={archiving}
        onConfirm={archive}
      />

      {error === null ? null : (
        <p role="alert" className="w-full text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
