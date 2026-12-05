"use client"

import { ErrorNotice } from "@/components/affiliate/status-pill"
import { PageHeader } from "@/components/app-shell/page-header"

// The error state: one plain sentence and a way back. Nothing about the failure
// is guessed at, and no database message is shown.

export default function DisputeError({ reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <PageHeader title="Dispute" />
      <ErrorNotice message="This dispute could not be read. Nothing was changed. Try again in a moment." />
      <button
        type="button"
        className="mt-3 inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm font-semibold text-brand-ink"
        onClick={() => reset()}
      >
        Try again
      </button>
    </>
  )
}
