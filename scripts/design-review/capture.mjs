import { spawn } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// Take the review screenshots, and refuse to take one that fails a check.
//
// The order is the point. Chrome is driven over the DevTools protocol (with the
// WebSocket that is built into Node, so there is no new dependency), the page is
// given an exact viewport, the page's own assertion script reports what it found,
// and only a page that passes every assertion is captured. A page with a fallback
// font, a broken image, a console error, a contrast failure or horizontal
// overflow produces no file at all, and this script says which assertion failed
// and on which element.
//
//   node scripts/design-review/capture.mjs
//
// The pages are the ones the renderers write:
//
//   SCREENS=1 pnpm vitest run scripts/design-review/render-screens.test.ts \
//     scripts/design-review/render-system.test.ts
//
// They are plain HTML with the stylesheet and the fonts inline, so this needs no
// server and no network.

const CHROME = process.env.CHROME_PATH ?? "google-chrome"
const PORT = 9222
const ROOT = process.cwd()
const OUT = join(ROOT, "docs/design-review/visual-pass-2")

/** The pages that are captured, and where the renderer wrote them. */
const AFFILIATE = join(ROOT, "docs/design-review/affiliate/html")
const SYSTEM = join(ROOT, "docs/design-review/system/html")

const PAGES = [
  // The affiliate dashboard, with the chart's reading cursor on a day: a static
  // page cannot be hovered, so the hover state is rendered.
  { name: "affiliate-overview", file: join(AFFILIATE, "overview.html") },
  { name: "affiliate-overview-cursor", file: join(AFFILIATE, "overview-cursor.html") },
  { name: "affiliate-overview-empty", file: join(AFFILIATE, "overview-empty.html") },
  { name: "affiliate-overview-loading", file: join(AFFILIATE, "overview-loading.html") },
  { name: "affiliate-overview-error", file: join(AFFILIATE, "overview-error.html") },
  // The merchant overview: loaded, empty, loading and error.
  { name: "merchant-overview", file: join(AFFILIATE, "merchant-overview.html") },
  { name: "merchant-overview-empty", file: join(AFFILIATE, "merchant-overview-empty.html") },
  { name: "merchant-overview-loading", file: join(AFFILIATE, "merchant-overview-loading.html") },
  { name: "merchant-overview-error", file: join(AFFILIATE, "merchant-overview-error.html") },
  // The merchant products list: loaded, empty, loading and error.
  { name: "merchant-products", file: join(AFFILIATE, "merchant-products.html") },
  { name: "merchant-products-empty", file: join(AFFILIATE, "merchant-products-empty.html") },
  { name: "merchant-products-loading", file: join(AFFILIATE, "merchant-products-loading.html") },
  { name: "merchant-products-error", file: join(AFFILIATE, "merchant-products-error.html") },
  // The auth pages, whose photograph frame lost its pale edge in this pass.
  { name: "sign-in", file: join(SYSTEM, "sign-in.html") },
  { name: "sign-in-error", file: join(SYSTEM, "sign-in-error.html") },
  { name: "sign-up", file: join(SYSTEM, "sign-up.html") },
  { name: "sign-up-error", file: join(SYSTEM, "sign-up-error.html") },
]

/** The four widths the review looks at, and the height each one is paired with. */
const SIZES = [
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "768x1024", width: 768, height: 1024 },
  { label: "390x844", width: 390, height: 844 },
]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** A minimal DevTools client: send a command, resolve with its result. */
class Devtools {
  constructor(socket) {
    this.socket = socket
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Set()

    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data)

      if (message.id !== undefined) {
        const entry = this.pending.get(message.id)

        if (entry !== undefined) {
          this.pending.delete(message.id)
          if (message.error) entry.reject(new Error(message.error.message))
          else entry.resolve(message.result)
        }

        return
      }

      for (const listener of this.listeners) {
        listener(message)
      }
    })
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId
    this.nextId += 1

    // A flattened session carries its id beside `method`, not inside `params`:
    // a sessionId in params is what makes Page.enable "not found".
    const message = sessionId === undefined ? { id, method, params } : { id, method, params, sessionId }

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.socket.send(JSON.stringify(message))
    })
  }

  on(listener) {
    this.listeners.add(listener)
  }
}

async function browserSocket() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const version = await response.json()

      if (typeof version.webSocketDebuggerUrl === "string") {
        return version.webSocketDebuggerUrl
      }
    } catch {
      // Chrome is not listening yet.
    }

    await sleep(250)
  }

  throw new Error("Chrome did not expose a DevTools endpoint")
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.addEventListener("open", () => resolve(new Devtools(socket)))
    socket.addEventListener("error", () => reject(new Error("the DevTools socket failed")))
  })
}

/** The assertions a page has to pass, and the words to report them in. */
function failuresFor(result, size, consoleErrors) {
  const failures = []

  if (result === null || result === undefined) {
    return ["the page never reported a result"]
  }

  if (!result.fontLoaded) failures.push(`Inter is not loaded (${result.fontFaces} face(s) found)`)
  if (!result.fontCheck) failures.push("document.fonts.check('15px Inter') is false")
  if (result.serif.length > 0) failures.push(`a non-Inter family is in use: ${result.serif.join(", ")}`)

  if (result.imagesBroken > 0) {
    const broken = result.images
      .filter((image) => image.rendered && (!image.complete || image.width === 0))
      .map((image) => image.src)

    failures.push(`broken image: ${broken.join(", ")}`)
  }

  const errors = result.errors.concat(consoleErrors)

  if (errors.length > 0) failures.push(`console error: ${errors.slice(0, 3).join(" | ")}`)
  if (result.overflow > 1) failures.push(`horizontal overflow of ${result.overflow}px`)

  if (result.contrastCount > 0) {
    const first = result.contrast[0]

    failures.push(
      `contrast ${first.ratio}:1 on "${first.text}" (${first.colour} on ${first.background})`,
    )
  }

  if (result.width !== size.width) {
    failures.push(`rendered at ${result.width}px, not ${size.width}px`)
  }

  return failures
}

mkdirSync(OUT, { recursive: true })

// The folder is replaced, not appended to: a screenshot that is no longer
// produced is a screenshot that no longer describes the product.
for (const name of readdirSync(OUT)) {
  if (name.endsWith(".png")) {
    rmSync(join(OUT, name))
  }
}

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    "--disable-lcd-text",
    "--force-device-scale-factor=1",
    "--disable-background-networking",
    "--disable-extensions",
    `--remote-debugging-port=${PORT}`,
    "--user-data-dir=/tmp/design-review-chrome",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const report = []

try {
  const devtools = await connect(await browserSocket())

  // One tab, reused: the page is reloaded for each page and each width.
  const { targetId } = await devtools.send("Target.createTarget", { url: "about:blank" })
  const { sessionId } = await devtools.send("Target.attachToTarget", { targetId, flatten: true })

  const session = {
    send: (method, params) => devtools.send(method, params, sessionId),
    on: (listener) => devtools.on(listener),
  }

  await session.send("Page.enable")
  await session.send("Runtime.enable")
  await session.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  })

  for (const page of PAGES) {
    if (statSync(page.file, { throwIfNoEntry: false }) === undefined) {
      report.push({ page: page.name, size: "-", status: "missing", failures: ["no html file"] })
      continue
    }

    for (const size of SIZES) {
      const consoleErrors = []

      const collect = (message) => {
        if (message.sessionId !== sessionId) return

        if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
          consoleErrors.push(
            message.params.args
              .map((arg) => String(arg.value ?? arg.description ?? ""))
              .join(" ")
              .slice(0, 200),
          )
        }

        if (message.method === "Runtime.exceptionThrown") {
          consoleErrors.push(
            String(message.params.exceptionDetails.text ?? "uncaught exception").slice(0, 200),
          )
        }
      }

      session.on(collect)

      await session.send("Emulation.setDeviceMetricsOverride", {
        width: size.width,
        height: size.height,
        deviceScaleFactor: 1,
        mobile: false,
      })

      await session.send("Page.navigate", { url: `file://${page.file}` })

      let result = null

      for (let attempt = 0; attempt < 60; attempt += 1) {
        await sleep(100)

        const evaluated = await session.send("Runtime.evaluate", {
          expression: "window.__reviewResult === undefined ? null : window.__reviewResult",
          returnByValue: true,
        })

        if (evaluated.result?.value) {
          result = evaluated.result.value
          break
        }
      }

      // The assertion script writes its result after the fonts settle; give the
      // console hooks a moment to have seen everything that was going to happen.
      await sleep(150)

      const failures = failuresFor(result, size, consoleErrors)

      if (failures.length > 0) {
        report.push({ page: page.name, size: size.label, status: "refused", failures })
        continue
      }

      const shot = await session.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
      const target = join(OUT, `${page.name}--${size.label}.png`)

      writeFileSync(target, Buffer.from(shot.data, "base64"))

      report.push({
        page: page.name,
        size: size.label,
        status: "saved",
        failures: [],
        bytes: statSync(target).size,
        fonts: result.fontFaces,
        images: result.images.filter((image) => image.rendered).length,
        hidden: result.imagesHidden,
        contrast: result.contrastCount,
        gradient: result.onGradient,
        shift: result.shift,
      })
    }
  }
} finally {
  chrome.kill("SIGKILL")
}

const lines = report.map((row) => {
  const detail =
    row.failures.length === 0
      ? `  ${row.fonts} Inter face(s), ${row.images} image(s) rendered (${row.hidden} hidden), ${row.contrast} contrast failure(s), ${row.gradient} run(s) on a gradient, CLS ${row.shift}, ${Math.round(row.bytes / 1024)} KB`
      : `  ${row.failures.join("; ")}`

  return `${row.status.padEnd(9)} ${row.page.padEnd(17)} ${row.size.padEnd(9)}${detail}`
})

process.stdout.write(`\n${lines.join("\n")}\n`)

const refused = report.filter((row) => row.status !== "saved")

if (refused.length > 0) {
  process.stdout.write(`\n${refused.length} capture(s) refused.\n`)
  process.exitCode = 1
} else {
  process.stdout.write(`\n${report.length} screenshots saved, every assertion passed.\n`)
}
