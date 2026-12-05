#!/usr/bin/env node
// The email review screenshots, taken in Chrome from the style guide's own frames.
//
// What it does, per page written by scripts/design-review/render-emails.test.ts:
//
//   1. opens it at its own width in headless Chrome;
//   2. refuses to save a picture of a message that is broken: an image that did
//      not load, a console error, or a text/background pair under 4.5:1 (3:1 for
//      large text) fails the run and nothing is written for that page;
//   3. screenshots the whole document, so a message that grew past the frame is
//      still reviewed in full.
//
// A screenshot of a broken email is worse than no screenshot: it looks like a
// design decision. That is why the checks run first and the shutter second.
//
// Usage:
//   SCREENS=1 pnpm vitest run scripts/design-review/render-emails.test.ts
//   node scripts/design-review/capture-emails.mjs
//
// CHROME_PATH overrides the browser, which is what a machine without Playwright's
// own download needs.

import { existsSync, mkdirSync, readdirSync } from "node:fs"
import { join } from "node:path"

import { chromium } from "@playwright/test"

const HTML_DIR = join(process.cwd(), "docs/design-review/emails-2/html")
const OUT_DIR = join(process.cwd(), "docs/design-review/emails-2")
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome"

/**
 * Which variants are committed.
 *
 * Three for every message (600 light, 600 dark, 360 light) and the phone in dark
 * mode for the two messages that are read on a phone in a hurry: the receipt with
 * its download link, and the code somebody is copying into another screen.
 */
const DARK_PHONE = new Set(["purchase_receipt", "step_up_code"])

/** Every page the renderer wrote, as {name, width, mode}. */
function pages() {
  if (!existsSync(HTML_DIR)) {
    throw new Error(`No review pages in ${HTML_DIR}. Run the renderer first.`)
  }

  return readdirSync(HTML_DIR)
    .filter((file) => file.endsWith(".html"))
    .map((file) => {
      const match = /^(.+)-(\d{3})-(light|dark)\.html$/.exec(file)

      if (match === null) {
        throw new Error(`Unexpected review page name: ${file}`)
      }

      return { file, name: match[1], width: Number(match[2]), mode: match[3] }
    })
}

/** The audit run inside the page, before anything is captured. */
function audit() {
  const failures = { images: [], contrast: [], console: [] }

  const parse = (value) => {
    const match = /rgba?\(([^)]+)\)/.exec(value ?? "")

    if (match === null) {
      return null
    }

    const parts = match[1].split(",").map((part) => Number(part.trim()))

    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
  }

  const luminance = ({ r, g, b }) => {
    const channel = (value) => {
      const scaled = value / 255

      return scaled <= 0.03928 ? scaled / 12.92 : Math.pow((scaled + 0.055) / 1.055, 2.4)
    }

    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  }

  const ratio = (a, b) => {
    const first = luminance(a)
    const second = luminance(b)
    const lighter = Math.max(first, second)
    const darker = Math.min(first, second)

    return (lighter + 0.05) / (darker + 0.05)
  }

  const backgroundOf = (element) => {
    let node = element

    while (node !== null) {
      const colour = parse(getComputedStyle(node).backgroundColor)

      if (colour !== null && colour.a > 0.5) {
        return colour
      }

      node = node.parentElement
    }

    return { r: 255, g: 255, b: 255, a: 1 }
  }

  for (const image of Array.from(document.images)) {
    if (!image.complete || image.naturalWidth === 0) {
      failures.images.push(image.getAttribute("src") ?? "(no src)")
    }
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)

  while (walker.nextNode() !== null) {
    const node = walker.currentNode
    const text = (node.textContent ?? "").trim()
    const element = node.parentElement

    if (text === "" || element === null) {
      continue
    }

    const style = getComputedStyle(element)
    const box = element.getBoundingClientRect()

    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) === 0 ||
      box.width === 0 ||
      box.height === 0
    ) {
      continue
    }

    const foreground = parse(style.color)

    if (foreground === null) {
      continue
    }

    const background = backgroundOf(element)
    const measured = ratio(foreground, background)
    const size = Number.parseFloat(style.fontSize)
    const bold = Number(style.fontWeight) >= 700
    const large = size >= 24 || (bold && size >= 18.66)
    const minimum = large ? 3 : 4.5

    if (measured < minimum) {
      failures.contrast.push({
        text: text.slice(0, 48),
        ratio: Number(measured.toFixed(2)),
        minimum,
        foreground: style.color,
        background: `rgb(${background.r}, ${background.g}, ${background.b})`,
        size,
      })
    }
  }

  return failures
}

const all = pages()
const wanted = all.filter(
  (page) => page.width === 600 || (page.width === 360 && (page.mode === "light" || DARK_PHONE.has(page.name))),
)

mkdirSync(OUT_DIR, { recursive: true })

const browser = await chromium.launch({
  executablePath: existsSync(CHROME) ? CHROME : undefined,
  args: ["--no-sandbox", "--hide-scrollbars", "--force-color-profile=srgb"],
})

const problems = []
let saved = 0

for (const page of wanted) {
  const tab = await browser.newPage({
    viewport: { width: page.width, height: 900 },
    deviceScaleFactor: 1,
  })

  const consoleErrors = []

  tab.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text())
    }
  })
  tab.on("pageerror", (error) => {
    consoleErrors.push(error.message)
  })

  const url = `file://${join(HTML_DIR, page.file)}`

  await tab.goto(url, { waitUntil: "load" })
  await tab.waitForTimeout(120)

  const auditResult = await tab.evaluate(audit)
  const failed =
    auditResult.images.length > 0 || auditResult.contrast.length > 0 || consoleErrors.length > 0

  if (failed) {
    problems.push({ page: page.file, ...auditResult, console: consoleErrors })
  } else {
    const target = join(OUT_DIR, `${page.name}-${page.width}-${page.mode}.png`)

    await tab.screenshot({ path: target, fullPage: true })
    saved += 1
  }

  await tab.close()
}

await browser.close()

console.log(`captured ${saved} of ${wanted.length} pages`)

if (problems.length > 0) {
  console.error(`refused ${problems.length} page(s):`)
  console.error(JSON.stringify(problems, null, 2))
  process.exitCode = 1
}
