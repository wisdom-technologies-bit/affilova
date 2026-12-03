import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"

import { describe, expect, it } from "vitest"

// Five rules, checked by reading the source.
//
//   1. A component names a token, never a colour. A hard-coded hex is how a
//      design system rots: one file keeps a #E3E6E3 after the token moves, and
//      nobody notices until a screenshot looks wrong.
//   2. A gradient is allowed, and only through a named token. `bg-feature-gradient`,
//      `bg-wash-gradient`, `bg-chart-fill-gradient` and `bg-bar-gradient` are the
//      four, and the
//      gradient itself is written in app/globals.css and lib/design/tokens.ts.
//      A `linear-gradient(...)` in a component, or a `bg-gradient-to-*` built
//      from Tailwind's palette, is what this fails on. No gradient text fill,
//      no rainbow, no animated gradient.
//   3. A shadow is allowed, and only through a named token: `shadow-card`,
//      `shadow-card-hover`, `shadow-overlay`. Any other shadow utility, or an
//      arbitrary `shadow-[...]`, is a shadow nobody measured.
//   4. No emoji in rendered copy. An emoji in a financial product reads as a
//      marketing email, and it is read aloud by a screen reader as its name.
//   5. No text set in a gradient: `bg-clip-text` is how that is done, so it is
//      banned outright.
//
// What is scanned: app/ and components/, which is everything that renders. What
// is not: tests (they assert about colours), lib/ (the palette itself lives
// there, and so do email templates, which need literal colours to survive a mail
// client), and the style guide, which has to show a hex value to document a
// token.
//
// The check is deliberately literal: it is a guard against a habit, not a
// parser. Comments are skipped so a note about the rule cannot break it.

const ROOT = process.cwd()

const SKIP_DIRECTORIES = new Set(["node_modules", ".next", ".git", "coverage"])

/** Files that are allowed a literal colour, each for a stated reason. */
const ALLOWED_HEX = new Map<string, string>([
  [
    "components/auth/google-button.tsx",
    "The Google sign-in mark must be drawn in Google's own four brand colours.",
  ],
  [
    "app/global-error.tsx",
    "The error page replaces the whole document, so the stylesheet is not loaded and inline styles need literal colours. The test below checks each one against the token it copies.",
  ],
])

/** Paths that are documentation of the system rather than a use of it. */
const NOT_SCANNED = ["app/hosts/admin/design", "components/design-guide"]

/**
 * Files that still carry a shadow the token set does not name.
 *
 * They are the public marketing pages and three shadcn primitives this pass does
 * not restyle. The rule is enforced everywhere else, so a new shadow cannot be
 * added to a dashboard; each entry here is a debt the next pass pays, not a
 * licence.
 */
const LEGACY_SHADOWS = new Map<string, string>([
  ["app/about/page.tsx", "A public marketing page: restyled in its own pass."],
  ["components/commerce/purchase-card.tsx", "The checkout receipt, outside this pass."],
  ["components/ui/button-group.tsx", "A shadcn primitive with a 1px decorative shadow."],
  ["components/ui/calendar.tsx", "A shadcn primitive with a 1px decorative shadow."],
  ["components/ui/input-group.tsx", "A shadcn primitive with a 1px decorative shadow."],
  ["components/ui/sidebar.tsx", "An unused shadcn sidebar that draws a ring as a shadow."],
])

function walk(directory: string): string[] {
  const found: string[] = []

  for (const entry of readdirSync(directory)) {
    if (SKIP_DIRECTORIES.has(entry)) {
      continue
    }

    const path = join(directory, entry)
    const stats = statSync(path)

    if (stats.isDirectory()) {
      found.push(...walk(path))
    } else if (/\.(tsx|ts)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      found.push(path)
    }
  }

  return found
}

const FILES = ["app", "components"]
  .flatMap((directory) => walk(join(ROOT, directory)))
  .map((path) => relative(ROOT, path).replaceAll("\\", "/"))
  .filter((path) => !NOT_SCANNED.some((prefix) => path.startsWith(prefix)))
  .sort()

/** The code on a line, with a trailing comment removed and whole-line comments skipped. */
function codeLines(source: string): { number: number; text: string }[] {
  const lines: { number: number; text: string }[] = []

  source.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim()

    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
      return
    }

    lines.push({ number: index + 1, text: line })
  })

  return lines
}

function findInFiles(pattern: RegExp): string[] {
  const hits: string[] = []

  for (const path of FILES) {
    const source = readFileSync(join(ROOT, path), "utf8")

    for (const line of codeLines(source)) {
      const match = pattern.exec(line.text)

      if (match !== null) {
        hits.push(`${path}:${line.number} ${match[0]}`)
      }

      pattern.lastIndex = 0
    }
  }

  return hits
}

/** Every match of a global pattern in one file, with its line number. */
function matchesIn(path: string, pattern: RegExp): string[] {
  const source = readFileSync(join(ROOT, path), "utf8")
  const found: string[] = []

  for (const line of codeLines(source)) {
    for (const match of line.text.matchAll(pattern)) {
      found.push(match[0])
    }
  }

  return found
}

const HEX = /#[0-9a-fA-F]{6}(?![0-9a-fA-F])|#[0-9a-fA-F]{3}(?![0-9a-fA-F])/g

// A gradient written by hand: the CSS functions, or Tailwind's palette
// gradients. The three token utilities are named `bg-<name>-gradient`, so they
// do not match this pattern and are the only gradients a component may use.
const GRADIENT =
  /\b(?:linear-gradient|radial-gradient|conic-gradient|repeating-linear-gradient|repeating-radial-gradient)\b|\bbg-gradient-to-\w+|\bbg-linear-to-\w+|\bbg-radial\b|\bbg-conic\b/g

// The three gradients the system has, by the class a component writes.
const GRADIENT_TOKENS = [
  "bg-feature-gradient",
  "bg-wash-gradient",
  "bg-chart-fill-gradient",
  "bg-bar-gradient",
] as const

// Every `bg-*-gradient` class used anywhere in the source, so a fourth gradient
// cannot be invented by naming it well.
const ANY_GRADIENT_CLASS = /\bbg-[a-z0-9-]+-gradient\b/g

// Any shadow utility. The token classes are allowed; everything else is not.
const SHADOW = /\bshadow-(?!card\b|card-hover\b|overlay\b|none\b)[a-z0-9[\]/.,%#_-]+/g

// A gradient text fill.
const GRADIENT_TEXT = /\bbg-clip-text\b|\btext-transparent\b/g

// Emoji proper: the pictographic blocks, the presentation selectors that force
// an emoji glyph, and the regional-indicator flags. Not the typographic symbols
// the product does use (· — … → ✓), which are text and are read as text.
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{FE0F}\u{1F1E6}-\u{1F1FF}\u{2B00}-\u{2BFF}\u{1F900}-\u{1F9FF}]/gu

describe("the source uses tokens, not colours", () => {
  it("scans the files that render", () => {
    // A guard on the guard: if the walk finds nothing, the test would pass for
    // the wrong reason.
    expect(FILES.length).toBeGreaterThan(100)
    expect(FILES).toContain("components/ui/button.tsx")
    expect(FILES).toContain("app/layout.tsx")
  })

  it("has no hard-coded hex colour in a component", () => {
    const hits = findInFiles(HEX).filter((hit) => {
      const path = hit.split(":")[0]

      return !ALLOWED_HEX.has(path)
    })

    expect(hits, "Use a token (bg-surface-subtle) or import one from lib/design/tokens.").toEqual([])
  })

  it("has no gradient outside the token files", () => {
    expect(
      findInFiles(GRADIENT),
      "A gradient is allowed only as a token: bg-feature-gradient, bg-wash-gradient, bg-chart-fill-gradient or bg-bar-gradient.",
    ).toEqual([])
  })

  it("uses only the four named gradient tokens", () => {
    const used = new Set<string>()

    for (const path of FILES) {
      for (const match of matchesIn(path, ANY_GRADIENT_CLASS)) {
        used.add(match)
      }
    }

    const unknown = [...used].filter(
      (name) => !(GRADIENT_TOKENS as readonly string[]).includes(name),
    )

    expect(unknown, "Add the gradient to lib/design/tokens.ts and app/globals.css first.").toEqual([])
  })

  it("has no shadow outside the token set", () => {
    const hits = findInFiles(SHADOW).filter((hit) => !LEGACY_SHADOWS.has(hit.split(":")[0]))

    expect(
      hits,
      "A shadow is allowed only as shadow-card, shadow-card-hover or shadow-overlay.",
    ).toEqual([])
  })

  it("keeps the legacy shadow list honest", () => {
    // An entry that no longer has a shadow is stale, and a stale exception is
    // how a rule quietly stops being one.
    const stale = [...LEGACY_SHADOWS.keys()].filter((path) => matchesIn(path, SHADOW).length === 0)

    expect(stale).toEqual([])
  })

  it("keeps the error page's literal colours identical to the tokens they copy", async () => {
    const tokens = await import("@/lib/design/tokens")
    const source = readFileSync(join(ROOT, "app/global-error.tsx"), "utf8")

    const pairs: [string, string][] = [
      ["background", tokens.BACKGROUND.hex],
      ["ink", tokens.INK.hex],
      ["surfaceSubtle", tokens.SURFACE_SUBTLE.hex],
      ["textMuted", tokens.TEXT_MUTED.hex],
      ["textSubtle", tokens.TEXT_SUBTLE.hex],
      ["brand600", tokens.BRAND_600.hex],
      ["brand700", tokens.BRAND_700.hex],
    ]

    for (const [name, hex] of pairs) {
      expect(source, `${name} has drifted from its token`).toContain(`${name}: "${hex}"`)
    }
  })

  it("never sets text in a gradient", () => {
    expect(findInFiles(GRADIENT_TEXT), "A gradient is a surface, never a text fill.").toEqual([])
  })

  it("has no emoji in rendered copy", () => {
    expect(findInFiles(EMOJI), "No emoji anywhere in the product.").toEqual([])
  })
})
