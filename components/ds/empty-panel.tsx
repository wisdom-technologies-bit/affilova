import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

// A designed empty state: a photograph on one side, what to do on the other.
//
// An empty screen is the first screen a new vendor sees, so it is a panel rather
// than an apology. It says what is missing, the two or three steps that are
// really available today, and the one button that starts them. The photograph is
// there because the steps are about work a person does at a desk, and it is
// decorative: alt="" and lazy, so it costs a screen reader nothing and costs a
// phone nothing until the rest of the page has loaded.
//
// A plain <img> rather than next/image, because next.config.mjs turns the image
// optimiser off: the component would render the same element and add its client
// runtime to the page for nothing. The width and the height are still stated, so
// the box is reserved before the file arrives and nothing shifts.
//
// The wash gradient is a token, and it is the quiet one: this is a panel on a
// page, not a second feature surface.

export interface EmptyPanelStep {
  /** One step, in the words of the thing a person does. */
  text: string
}

export interface EmptyPanelProps {
  /** A file from public/images/photography. Decorative, so it is described by the copy. */
  photo: { src: string; width: number; height: number }
  /** What is missing, in sentence case. The panel's h2. */
  heading: string
  /** One sentence under the heading. */
  body?: string
  /** Two or three real steps, in order. */
  steps: readonly EmptyPanelStep[]
  /** The one action. A Button or a Link. */
  action: ReactNode
  /** Id for the heading, so the section can be labelled by it. */
  headingId: string
  className?: string
}

export function EmptyPanel({
  photo,
  heading,
  body,
  steps,
  action,
  headingId,
  className,
}: EmptyPanelProps) {
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "grid overflow-hidden rounded-2xl border border-border bg-wash-gradient shadow-card md:grid-cols-2",
        className,
      )}
    >
      <div className="relative aspect-video md:aspect-auto md:h-full">
        <img
          src={photo.src}
          alt=""
          width={photo.width}
          height={photo.height}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      </div>

      <div className="p-6 sm:p-8">
        <h2 id={headingId} className="text-h2 text-foreground">
          {heading}
        </h2>

        {body === undefined ? null : (
          <p className="mt-2 max-w-[46ch] text-dense text-text-muted">{body}</p>
        )}

        <ol className="mt-4 space-y-3">
          {steps.map((step, index) => (
            <li key={step.text} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="tabular mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-caption font-medium text-brand-700"
              >
                {index + 1}
              </span>
              <span className="text-dense text-text-muted">{step.text}</span>
            </li>
          ))}
        </ol>

        <div className="mt-6">{action}</div>
      </div>
    </section>
  )
}
