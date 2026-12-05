// The loading state: the same boxes, in the same places, as the loaded page, so
// nothing moves when the data arrives.

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading the dispute</p>

      <div className="h-9 w-64 rounded-md bg-surface-muted" />

      <section className="rounded-lg border border-border bg-surface p-4">
        <div className="h-5 w-40 rounded bg-surface-muted" />
        <div className="mt-4 space-y-2">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4">
              <div className="h-4 w-24 rounded bg-surface-muted" />
              <div className="h-4 w-40 rounded bg-surface-muted" />
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <div className="h-5 w-32 rounded bg-surface-muted" />
        <div className="mt-4 space-y-3">
          {[0, 1, 2].map((row) => (
            <div key={row} className="border-l-2 border-border pl-3">
              <div className="h-4 w-48 rounded bg-surface-muted" />
              <div className="mt-1 h-3 w-32 rounded bg-surface-muted" />
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <div className="h-5 w-28 rounded bg-surface-muted" />
        <div className="mt-4 h-40 rounded bg-surface-muted" />
      </section>
    </div>
  )
}
