import { cpSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

// The stylesheet for the review pages, with the self-hosted fonts inlined.
//
// Two things made an earlier review screenshot lie about the typeface, and both
// were in this harness rather than in the product:
//
//   1. The build points at /_next/static/media/… (or ../media/… from inside a
//      chunk). The review pages are opened straight from disk, so every one of
//      those URLs was a 404 and the browser fell back to its default family.
//   2. The family itself is a variable: next/font sets --font-inter on the
//      element that carries its generated class. The review page carried no such
//      class, so `font-family: var(--font-inter), …` was invalid at computed-value
//      time and collapsed to the browser default, which is a serif.
//
// So this module does what the browser would have done in the app: it inlines
// each woff2 as a data URI and it hands back the class name that defines the
// family, so the page can put it on <html>. A screenshot taken from a page built
// this way reports Inter as loaded, and a font fallback can no longer pass
// unnoticed.

const CSS_DIR = join(process.cwd(), ".next/static/chunks")
const MEDIA_DIR = join(process.cwd(), ".next/static/media")

/** Every stylesheet the build emitted, in one string, with the fonts inlined. */
export function reviewCss(): string {
  let names: string[] = []

  try {
    names = readdirSync(CSS_DIR).filter((name) => name.endsWith(".css"))
  } catch {
    return ""
  }

  const joined = names.map((name) => readFileSync(join(CSS_DIR, name), "utf8")).join("\n")

  // `font-display: swap` is right in the app, where the font is preloaded: the
  // browser has it before it paints. On a review page the font is a data URI
  // inside an inline stylesheet, so the swap lands a frame or two after first
  // paint and every string that contains an Inter glyph moves by a pixel. That
  // is a harness artefact, not a product shift, and it would be measured as a
  // layout shift against a check that is meant to be about the entrance
  // animations. Blocking for the milliseconds a data URI needs removes the
  // artefact without changing what the page looks like.
  const blocking = joined.replace(/font-display:swap/g, "font-display:block")

  return blocking.replace(
    /(?:\/_next\/static\/media\/|\.\.\/media\/)([\w.-]+)/g,
    (whole, file: string) => {
      try {
        return `data:font/woff2;base64,${readFileSync(join(MEDIA_DIR, file)).toString("base64")}`
      } catch {
        return whole
      }
    },
  )
}

/** The class next/font puts on the element that defines --font-inter. */
export function fontClass(styles: string): string {
  const match = /\.([A-Za-z0-9_-]+__variable)\s*\{/.exec(styles)

  return match === null ? "" : match[1]
}

/**
 * The files a review page points at, copied beside it.
 *
 * The pages are opened from disk, so `/brand/affilova-logo-horizontal.svg` and
 * `/images/photography/dashboard-promo.jpg` are rewritten to `./brand/…` and
 * `./images/…`. Without the copy they are 404s, and a broken logo or a broken
 * photograph in a review screenshot is exactly the failure this pass exists to
 * stop shipping.
 */
export function copyAssets(output: string): void {
  for (const directory of ["brand", "images/photography"]) {
    const from = join(process.cwd(), "public", directory)

    if (statSync(from, { throwIfNoEntry: false }) === undefined) {
      continue
    }

    mkdirSync(join(output, directory), { recursive: true })
    cpSync(from, join(output, directory), { recursive: true })
  }
}
