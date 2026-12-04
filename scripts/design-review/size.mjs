import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

// First-load JavaScript per route, from the built HTML.
//
// The number a public page is judged on is the gzipped total of every script its
// HTML references: the `<script src>` tags and the `<link rel=preload as=script>`
// hints, which the browser fetches before it renders. It is a superset of what a
// modern browser executes, because the `nomodule` polyfill is in there and no
// current browser asks for it; docs/public-js-budget.md subtracts it and says so.
//
// Usage:
//
//   pnpm build
//   node scripts/design-review/size.mjs / /pricing /about
//   VERBOSE=1 node scripts/design-review/size.mjs /about
//
// No dependency, no analyser, no build flag: the HTML Next already wrote says
// exactly which files a visitor downloads, and `gzip -9` of each is the size on
// the wire.

const ROOT = process.cwd()

function sizeOf(url) {
  const path = join(ROOT, ".next", url.replace(/^\/_next\//, ""))

  if (!existsSync(path)) {
    return null
  }

  const buffer = readFileSync(path)

  return { raw: buffer.length, gzip: gzipSync(buffer, { level: 9 }).length }
}

function htmlFor(route) {
  const file = route === "/" ? "index.html" : `${route.slice(1)}.html`

  return join(ROOT, ".next/server/app", file)
}

let failed = false

for (const route of process.argv.slice(2)) {
  const htmlPath = htmlFor(route)

  if (!existsSync(htmlPath)) {
    console.log(`${route}: no built HTML at ${htmlPath}`)
    failed = true
    continue
  }

  const html = readFileSync(htmlPath, "utf8")
  const sources = [...html.matchAll(/<script[^>]*\ssrc="(\/_next\/[^"]+)"/g)].map((match) => match[1])
  const preloads = [...html.matchAll(/<link[^>]*\sas="script"[^>]*href="(\/_next\/[^"]+)"/g)].map((match) => match[1])
  const urls = [...new Set([...sources, ...preloads])]

  let gzip = 0
  let raw = 0
  const rows = []

  for (const url of urls) {
    const size = sizeOf(url.split("?")[0])

    if (size === null) {
      rows.push([url, "missing"])
      failed = true
      continue
    }

    gzip += size.gzip
    raw += size.raw
    rows.push([url, `${(size.gzip / 1024).toFixed(1)} kB gzip`])
  }

  console.log(`\n${route}: ${urls.length} scripts, ${(gzip / 1024).toFixed(1)} kB gzip, ${(raw / 1024).toFixed(1)} kB raw`)

  if (process.env.VERBOSE) {
    for (const [url, size] of rows) {
      console.log(`   ${url} ${size}`)
    }
  }
}

process.exitCode = failed ? 1 : 0
