import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"

import { describe, expect, it } from "vitest"

// The dialog naming rule, as a test.
//
// Every dialog in the product was unnamed to a screen reader. `DialogContent`
// generated its own title id and cloned a `DialogTitle` it could see in
// `children`; every dialog wraps its title in `DialogHeader`, so the clone never
// matched, no element carried the id, and `aria-labelledby` pointed at nothing.
// A screen reader announced "dialog", then read the contents with no idea what
// the dialog was for.
//
// The fix is to stop guessing: Radix generates the title and description ids in
// its Root, `DialogTitle` and `DialogDescription` print them, and the panel points
// at them once those have mounted. That is a runtime behaviour, and this file
// runs without a DOM, so the two halves of the proof live in two places:
//
//   * here, the structure. No dialog writes its own id, every dialog carries a
//     title, and every dialog either describes itself or says it has nothing to
//     describe.
//   * scripts/design-review/dialog-a11y.mjs, in a real browser with the real
//     components mounted: the dialog's accessible name resolves to an element
//     that exists in the document, and focus is trapped, Escaped and returned.
//
// Neither half is enough alone, which is why both are here.

const ROOT = process.cwd()
const SOURCE_DIRS = ["app", "components"]
const PRIMITIVE = join(ROOT, "components/ui/dialog.tsx")

function tsxFiles(): string[] {
  const files: string[] = []

  function walk(dir: string): void {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry)
      const stats = statSync(path)

      if (stats.isDirectory()) {
        if (entry === "node_modules" || entry === ".next" || entry === ".git") {
          continue
        }
        walk(path)
        continue
      }

      if (entry.endsWith(".tsx") && !entry.endsWith(".test.tsx")) {
        files.push(path)
      }
    }
  }

  for (const dir of SOURCE_DIRS) {
    walk(join(ROOT, dir))
  }

  return files
}

interface DialogSource {
  file: string
  /** The JSX between `<DialogContent` and its closing tag. */
  body: string
}

/** Every `<DialogContent>` in the source, with the JSX it wraps. */
function dialogs(): DialogSource[] {
  const found: DialogSource[] = []

  for (const path of tsxFiles()) {
    const source = readFileSync(path, "utf8")
    let index = source.indexOf("<DialogContent")

    while (index !== -1) {
      const close = source.indexOf("</DialogContent>", index)
      const line = source.slice(0, index).split("\n").length

      found.push({
        file: `${relative(ROOT, path)}:${line}`,
        body: close === -1 ? source.slice(index) : source.slice(index, close),
      })

      index = source.indexOf("<DialogContent", index + 1)
    }
  }

  return found
}

/** A file without its comments: the prose here quotes the bug it describes. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
}

describe("the dialog primitive", () => {
  const source = code(PRIMITIVE)

  it("does not write its own title or description ids", () => {
    // The bug, exactly: a generated id plus a cloneElement that could not reach
    // the title. Neither may come back.
    expect(source).not.toContain("aria-labelledby")
    expect(source).not.toContain("cloneElement")
    expect(source).not.toContain("useId")
  })

  it("leaves the naming to Radix, which prints the ids on the elements it owns", () => {
    expect(source).toContain("DialogPrimitive.Content")
    expect(source).toContain("DialogPrimitive.Title")
    expect(source).toContain("DialogPrimitive.Description")
  })

  it("renders its children as they are, so a title inside a header still mounts", () => {
    // The old panel mapped over children and rewrote one of them. A panel that
    // renders `{children}` cannot break a title that is nested one level down.
    expect(source).toContain("{children}")
    expect(source).not.toContain("React.Children.map")
  })
})

describe("every dialog in the product", () => {
  it("is found, so the two rules below are not measuring an empty list", () => {
    // Thirteen product dialogs plus the command palette wrapper.
    expect(dialogs().length).toBeGreaterThanOrEqual(14)
  })

  it("carries a DialogTitle, so it has an accessible name", () => {
    const unnamed = dialogs()
      .filter((dialog) => !dialog.body.includes("<DialogTitle"))
      .map((dialog) => dialog.file)

    expect(unnamed).toEqual([])
  })

  it("describes itself, or says it has nothing to describe", () => {
    const undescribed = dialogs()
      .filter(
        (dialog) =>
          !dialog.body.includes("<DialogDescription") &&
          !dialog.body.includes("aria-describedby={undefined}"),
      )
      .map((dialog) => dialog.file)

    expect(undescribed).toEqual([])
  })

  it("never passes its own aria-labelledby to the panel", () => {
    // A hand-written aria-labelledby is how the bug got in. A dialog that needs
    // a different name has a DialogTitle with different words.
    const manual = dialogs()
      .filter((dialog) => /<DialogContent[^>]*aria-labelledby/.test(dialog.body))
      .map((dialog) => dialog.file)

    expect(manual).toEqual([])
  })
})
