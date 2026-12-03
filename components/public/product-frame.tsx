// A product screenshot, in a frame that says "this is software".
//
// The frame is a 1px border, a 16px corner, the card shadow and a thin bar with
// three neutral dots. There is no fake address bar: a browser chrome with a made
// up URL is a drawing of a website, and this is a screenshot of the real thing.
//
// The image states its intrinsic size, so the frame reserves the box before the
// file arrives. It loads lazily by default, because on the pages that use it, it
// is never the first thing on the page. A frame that is the first thing (the home
// page's hero) passes `priority`: that removes the lazy attribute, raises the
// fetch priority and adds `sizes`, which is what makes the screenshot the LCP
// element without forcing an eager fetch anywhere else.
//
// The caption is visible, not a tooltip, and it says the data is an example: a
// screenshot of a product with numbers on it would otherwise read as a claim
// about what somebody earned.

import { cn } from "@/lib/utils"

export function ProductFrame({
  src,
  width,
  height,
  alt,
  caption = "Example data",
  priority = false,
  sizes,
  imageClassName = "block h-auto w-full",
  className,
}: {
  src: string
  width: number
  height: number
  alt: string
  caption?: string
  /** True only for the one screenshot above the fold on a page. */
  priority?: boolean
  /** The rendered width at each breakpoint. Required with `priority`. */
  sizes?: string
  /** Overrides the image's own classes, for a frame that crops on a phone. */
  imageClassName?: string
  className?: string
}) {
  return (
    <figure className={cn("m-0", className)}>
      <div className="overflow-hidden rounded-2xl border border-border bg-background shadow-card">
        <div aria-hidden="true" className="flex items-center gap-1.5 border-b border-border px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
        </div>
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          sizes={sizes}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          className={imageClassName}
        />
      </div>
      <figcaption className="mt-3 text-caption text-text-subtle">{caption}</figcaption>
    </figure>
  )
}
