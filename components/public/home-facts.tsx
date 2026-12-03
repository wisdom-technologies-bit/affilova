import type { IconComponent } from "@/components/ds/icons"

// The four facts under the hero.
//
// A tile is an icon disc, a short fact and the line that makes the fact true.
// Each one is read from a constant or from a behaviour the code has, and each
// has a row in docs/public-claims.md. Nothing here is a statistic: there is no
// count of products, vendors, affiliates or payouts, because the app publishes
// none and inventing one is the failure the copy rules exist to prevent.
//
// The disc is the tint disc the dashboard's KPI cards use, so the eye gets a
// small coloured anchor without a second colour being introduced. The icon is
// the second signal: the words say the fact on their own.

export interface HomeFact {
  icon: IconComponent
  title: string
  detail: string
  tone: "green" | "blue" | "violet" | "amber"
}

const DISC: Record<HomeFact["tone"], string> = {
  green: "bg-tint-green-bg text-tint-green-fg",
  blue: "bg-tint-blue-bg text-tint-blue-fg",
  violet: "bg-tint-violet-bg text-tint-violet-fg",
  amber: "bg-tint-amber-bg text-tint-amber-fg",
}

export function HomeFacts({ facts }: { facts: readonly HomeFact[] }) {
  return (
    <section aria-label="What the platform does" className="border-b border-border bg-background">
      <ul className="mx-auto grid w-full max-w-public gap-8 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-10 lg:py-12">
        {facts.map((fact) => (
          <li key={fact.title} className="flex gap-3">
            <span
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${DISC[fact.tone]}`}
            >
              <fact.icon aria-hidden="true" size="md" />
            </span>
            <div className="min-w-0">
              <p className="text-dense font-medium text-foreground">{fact.title}</p>
              <p className="mt-1 text-small text-text-muted">{fact.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
