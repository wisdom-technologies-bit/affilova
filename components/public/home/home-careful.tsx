import { PublicSection } from "@/components/public/public-section"

import { HOME_ICONS } from "./home-icons"

import { HOME_CAREFUL } from "@/lib/public/home"

// The quiet section: six things the build does that a person cannot see.
//
// It is a two-column list of statements, not a feature grid, and each one names a
// mechanism and where it acts: a second factor on a staff session, a code before
// a withdrawal, a download link that expires, a review and a scan before a
// product goes live, a refund that writes the ledger back, a limit on sign-in
// attempts.
//
// None of the six is filled. A filled Phosphor icon is reserved for a status
// (success, warning, danger, info), and these are not statuses: they are things
// that happen, so the icon is decorative and the sentence carries the meaning.

export function HomeCareful() {
  return (
    <PublicSection
      id="built-carefully"
      className="section-rise"
      eyebrow="Built carefully"
      heading="The parts you cannot see"
      description="Money software is mostly the rules around the money. These are the ones already in the build."
    >
      <ul className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
        {HOME_CAREFUL.map((item) => {
          const Icon = HOME_ICONS[item.icon]

          return (
            <li key={item.title} className="flex gap-4 border-t border-border pt-5">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-muted text-text-muted">
                <Icon aria-hidden="true" size="md" />
              </span>
              <div className="min-w-0">
                <h3 className="text-h3 text-foreground">{item.title}</h3>
                <p className="mt-1 text-dense text-text-muted">{item.fact}</p>
              </div>
            </li>
          )
        })}
      </ul>
    </PublicSection>
  )
}
