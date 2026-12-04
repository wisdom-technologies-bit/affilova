// The numbered steps, and the crop that goes beside each one.
//
// The big muted numeral is the Sage HR device the owner asked for: 01 in the
// tint of a rule rather than a filled badge, so the sequence is legible without
// four coloured circles competing with the headings.
//
// The crop is a real screenshot of the product, not a drawing of one. It is
// cropped with `object-position` rather than cut into a new file: the file
// stays the one the rest of the site serves, and the caption names the screen so
// a reader can tell what they are looking at. Every caption here names the
// screen and nothing more, which is what keeps it true whatever part of the
// screen the crop happens to show.
//
// The image is decorative in the accessibility sense only in that the caption
// already says what it is; the alt text repeats the screen and the fact that the
// data is an example, because a screenshot with numbers on it would otherwise
// read as a claim about what somebody earned.

export interface HomeStep {
  title: string
  body: string
  crop: {
    src: string
    width: number
    height: number
    /** Where to aim the crop, as a CSS object-position. */
    position: string
    caption: string
  }
}

function StepCrop({ step }: { step: HomeStep }) {
  const { crop } = step

  return (
    <figure className="m-0">
      <div className="overflow-hidden rounded-2xl border border-border bg-surface-subtle shadow-card">
        <img
          src={crop.src}
          alt={`A crop of ${crop.caption} on Affilova, with example data.`}
          width={crop.width}
          height={crop.height}
          loading="lazy"
          decoding="async"
          style={{ objectPosition: crop.position }}
          className="h-[200px] w-full object-cover sm:h-[220px]"
        />
      </div>
      <figcaption className="mt-2 text-caption text-text-subtle">{crop.caption}</figcaption>
    </figure>
  )
}

export function HomeSteps({ steps }: { steps: readonly HomeStep[] }) {
  return (
    <ol className="space-y-14 lg:space-y-20">
      {steps.map((step, index) => (
        <li
          key={step.title}
          className="grid items-center gap-6 sm:grid-cols-2 sm:gap-10 lg:grid-cols-12 lg:gap-12"
        >
          <div className={index % 2 === 0 ? "lg:col-span-6" : "lg:col-span-6 lg:order-2"}>
            {/* The numeral is a device, not a label, so it is hidden from a screen
                reader; it is still drawn at a contrast a person can read, because
                "decorative" is not a licence for text that disappears. */}
            <p aria-hidden="true" className="text-[44px] font-semibold leading-none tracking-tight text-text-subtle">
              {String(index + 1).padStart(2, "0")}
            </p>
            <h3 className="mt-3 text-h2 text-foreground">{step.title}</h3>
            <p className="mt-2 max-w-md text-body text-text-muted">{step.body}</p>
          </div>

          <div className={index % 2 === 0 ? "lg:col-span-6" : "lg:col-span-6 lg:order-1"}>
            <StepCrop step={step} />
          </div>
        </li>
      ))}
    </ol>
  )
}
