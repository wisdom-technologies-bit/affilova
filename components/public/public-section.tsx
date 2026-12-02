import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

// The rhythm every public section shares.
//
// One measure (1200px), one vertical step (96px from 1024px up, 64px below), and
// one heading block: a short rule and a word above the heading, then the heading,
// then at most two sentences. The eyebrow is the Sage HR device the owner asked
// for: a 32px rule and a small word, which tells a reader where they are without
// a second line of navigation.
//
// The heading level is a prop because a page has exactly one h1 and every other
// section is an h2. Nothing here invents a heading level from the visual size.
//
// A section that needs a different ground (the dark closing band, the tinted
// calculator) passes `tone`, so the same padding and measure still apply and the
// page cannot drift into three different widths.

export type SectionTone = "page" | "subtle" | "wash"

const TONE_CLASS: Record<SectionTone, string> = {
  page: "bg-background",
  subtle: "bg-surface-subtle",
  wash: "bg-wash-gradient",
}

export interface PublicSectionProps {
  /** The small word above the heading, with a rule before it. */
  eyebrow?: string
  /** The heading, as a plain statement of eight words at most. */
  heading?: ReactNode
  /** The heading level this section uses. Defaults to h2. */
  headingLevel?: 2 | 3
  /** One or two sentences under the heading. */
  description?: ReactNode
  /** An action drawn to the right of the heading on a wide screen. */
  action?: ReactNode
  tone?: SectionTone
  /** An id for in-page links, and for the aria-labelledby on the section. */
  id?: string
  className?: string
  children: ReactNode
}

export function PublicSection({
  eyebrow,
  heading,
  headingLevel = 2,
  description,
  action,
  tone = "page",
  id,
  className,
  children,
}: PublicSectionProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3"
  const labelledBy = id !== undefined && heading !== undefined ? `${id}-heading` : undefined

  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={cn(TONE_CLASS[tone], "scroll-mt-24 py-16 lg:py-24", className)}
    >
      <div className="mx-auto w-full max-w-public px-6">
        {heading === undefined ? null : (
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              {eyebrow === undefined ? null : (
                <p className="flex items-center gap-3 text-caption font-medium text-brand-600">
                  <span aria-hidden="true" className="h-px w-8 bg-brand-500" />
                  {eyebrow}
                </p>
              )}
              <Heading
                id={labelledBy}
                className="mt-3 text-h1 text-foreground lg:text-display-sm"
              >
                {heading}
              </Heading>
              {description === undefined ? null : (
                <div className="mt-4 max-w-xl text-body text-text-muted">{description}</div>
              )}
            </div>
            {action === undefined ? null : <div className="shrink-0">{action}</div>}
          </div>
        )}
        <div className={heading === undefined ? undefined : "mt-10 lg:mt-12"}>{children}</div>
      </div>
    </section>
  )
}
