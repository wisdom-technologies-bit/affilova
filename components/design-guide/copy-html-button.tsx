"use client"

import { useState } from "react"

// Copy the whole of a message's HTML, for the four Supabase Auth templates.
//
// Those four are not sent by this app: the owner pastes them into the Supabase
// dashboard, so the style guide is where the file is read and copied from. The
// button is the one piece of JavaScript on the Emails page, and it exists only
// because selecting four thousand characters by hand and not missing the first
// line is a thing people get wrong.
//
// The HTML is passed in as a prop from the server render, so nothing is fetched
// and the clipboard gets exactly the string the export script writes.

export interface CopyHtmlButtonProps {
  html: string
  label?: string
}

export function CopyHtmlButton({ html, label = "Copy HTML" }: CopyHtmlButtonProps) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")

  async function copy() {
    try {
      await navigator.clipboard.writeText(html)
      setState("copied")
    } catch {
      setState("failed")
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => {
          void copy()
        }}
        className="inline-flex h-9 items-center rounded-md border border-border-strong px-3 text-small font-medium text-foreground hover:bg-surface-subtle"
      >
        {label}
      </button>
      <span aria-live="polite" className="text-caption text-text-muted">
        {state === "copied" ? "Copied. Paste it into the Supabase template box." : null}
        {state === "failed" ? "The browser refused the clipboard. Select the HTML below instead." : null}
      </span>
    </div>
  )
}
