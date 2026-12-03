import { PublicSection } from "@/components/public/public-section"

import { HOME_STEPS } from "@/lib/public/home"

// The four steps, as the Sage HR reference numbers them: a large muted numeral,
// a plain statement of what happens, and a crop of the screen where it happens.
//
// The numeral is 56px and set in `text-border-control`, which is 3.50:1 on white:
// muted, and still three times the contrast a 24px-or-larger run of text needs, so
// a person with low vision reads it rather than guessing at a pale shape. It is
// decorative in the sense that the heading below repeats the order, so it is
// aria-hidden and the ordered list carries the sequence for a screen reader.
//
// Each crop is the real screen, cut from the review harness at twice the size it
// is drawn here and never more than 120 KB, and it is lazy: it is below the first
// screenful on every device. The frame reserves the box from the image's own
// width and height, so the text beside it never moves while it arrives.
//
// The rows alternate which side the crop sits on. On a phone the text comes first
// and the crop follows it, which is the order a person reads.

export function HomeSteps() {
  return (
    <PublicSection
      id="how-it-works"
      className="section-rise"
      eyebrow="How it works"
      heading="How a sale happens"
      description="Four steps between a vendor adding a product and the money being divided. Each screen below is the product itself, with example data."
    >
      <ol className="mt-2 divide-y divide-border">
        {HOME_STEPS.map((step, index) => {
          const cropFirst = index % 2 === 1

          return (
            <li
              key={step.number}
              className="grid gap-8 py-10 first:pt-0 last:pb-0 lg:grid-cols-12 lg:items-center lg:gap-12 lg:py-14"
            >
              <div className={cropFirst ? "lg:col-span-6 lg:order-2" : "lg:col-span-6"}>
                <p aria-hidden="true" className="tabular text-[56px] font-semibold leading-none tracking-tight text-border-control">
                  {step.number}
                </p>
                <h3 className="mt-4 text-h1 text-foreground lg:text-display-sm">{step.title}</h3>
                <p className="mt-3 max-w-[46ch] text-body text-text-muted">{step.body}</p>
              </div>

              <div className={cropFirst ? "lg:col-span-6 lg:order-1" : "lg:col-span-6"}>
                <div className="aspect-[16/10] overflow-hidden rounded-2xl border border-border bg-surface-subtle shadow-card">
                  <img
                    src={step.shot.src}
                    alt={step.shot.alt}
                    width={step.shot.width}
                    height={step.shot.height}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover object-top"
                  />
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </PublicSection>
  )
}
