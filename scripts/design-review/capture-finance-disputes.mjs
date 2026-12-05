import { spawn } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// Take the review screenshots of the dispute and reconciliation screens, and
// refuse to take one that fails a check.
//
// The pages are the ones render-finance-disputes.test.ts writes:
//
//   SCREENS=1 pnpm vitest run scripts/design-review/render-finance-disputes.test.ts
//   node scripts/design-review/capture-finance-disputes.mjs
//
// Each page is loaded at four widths with the page's own assertion script in its
// head, and a page that reports a font fallback, a broken image, a console
// error, a contrast failure, horizontal overflow or a layout shift produces no
// file at all: the report says which assertion failed instead. The machinery is
// the same as capture.mjs (Chrome over DevTools, the WebSocket in Node, no new
// dependency); only the page list, the output folder and the file names differ,
// because these screens are a separate review.

const CHROME = process.env.CHROME_PATH ?? "google-chrome"
const PORT = 9223
const ROOT = process.cwd()
const SOURCE = join(ROOT, "docs/design-review/finance-disputes/html")
const OUT = join(ROOT, "docs/design-review/finance-disputes")

/** Every page the renderer writes, with the name its screenshots get. */
const PAGES = [
  "queue-loaded",
  "queue-due-soon",
  "queue-overdue",
  "queue-empty",
  "queue-loading",
  "queue-error",
  "detail-no-evidence",
  "detail-evidence",
  "detail-submitted",
  "detail-overdue",
  "detail-remove-dialog",
  "reconciliation-clean",
  "reconciliation-mismatches",
  "reconciliation-outage",
  "reconciliation-chart",
  "reconciliation-table",
  "reconciliation-error",
].map((name) => ({ name, file: join(SOURCE, `${name}.html`) }))

const SIZES = [
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "768x1024", width: 768, height: 1024 },
  { label: "390x844", width: 390, height: 844 },
]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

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

    const message = { id, method, params }

    if (sessionId !== undefined) {
      message.sessionId = sessionId
    }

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
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`)

      if (response.ok) {
        const body = await response.json()

        if (body.webSocketDebuggerUrl) {
          return body.webSocketDebuggerUrl
        }
      }
    } catch {
      // Chrome is still starting.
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

  if (result.shift !== 0) failures.push(`layout shift of ${result.shift}`)

  return failures
}

mkdirSync(OUT, { recursive: true })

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
    "--user-data-dir=/tmp/design-review-chrome-finance",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const report = []

try {
  const devtools = await connect(await browserSocket())
  const { targetId } = await devtools.send("Target.createTarget", { url: "about:blank" })
  const { sessionId } = await devtools.send("Target.attachToTarget", { targetId, flatten: true })

  const session = {
    send: (method, params) => devtools.send(method, params, sessionId),
    on: (listener) => devtools.on(listener),
  }

  await session.send("Page.enable")
  await session.send("Runtime.enable")

  async function evaluate(expression) {
    const evaluated = await session.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })

    return evaluated.result?.value
  }

  async function load(page, size) {
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
    })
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

      const value = await evaluate(
        "window.__reviewResult === undefined ? null : window.__reviewResult",
      )

      if (value) {
        result = value
        break
      }
    }

    await sleep(150)

    // A page taller than the viewport has images with loading="lazy" the browser
    // has honestly not fetched. Scroll to the foot, ask for them eagerly, and
    // poll until the browser has tried: a missing file settles as complete with
    // no width, so the check still catches it.
    if (result !== null && result.images !== undefined) {
      await evaluate(
        "window.scrollTo(0, document.documentElement.scrollHeight);" +
          "Array.prototype.forEach.call(document.images, function (image) { image.loading = 'eager' });" +
          "true",
      )

      for (let attempt = 0; attempt < 40; attempt += 1) {
        await sleep(100)

        const value = await evaluate(
          "window.__reviewImages === undefined ? null : window.__reviewImages()",
        )

        if (value === null || value === undefined) {
          break
        }

        result = { ...result, ...value }

        if (value.imagesBroken === 0) {
          break
        }
      }

      await evaluate("window.scrollTo(0, 0)")
      await sleep(120)
    }

    return result
  }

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

      const result = await load(page, size)
      const failures = failuresFor(result, size, consoleErrors)

      if (failures.length > 0) {
        report.push({ page: page.name, size: size.label, status: "refused", failures })
        continue
      }

      // The whole page, not the viewport: a crowded row or a wrapped timeline is
      // what this pass is looking for, and it is usually below the fold.
      const metrics = await session.send("Page.getLayoutMetrics")
      const height = Math.min(
        6000,
        Math.ceil(metrics.cssContentSize?.height ?? size.height),
      )

      const shot = await session.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: size.width, height, scale: 1 },
      })

      writeFileSync(
        join(OUT, `${page.name}-${size.label}.png`),
        Buffer.from(shot.data, "base64"),
      )

      report.push({ page: page.name, size: size.label, status: "saved", failures: [] })
    }
  }
} finally {
  chrome.kill("SIGTERM")
}

const refused = report.filter((entry) => entry.status !== "saved")
const saved = report.filter((entry) => entry.status === "saved")

writeFileSync(join(OUT, "capture-report.json"), `${JSON.stringify(report, null, 2)}\n`)

for (const entry of report) {
  if (entry.status === "saved") {
    console.log(`  saved   ${entry.page} ${entry.size}`)
  } else {
    console.log(`  REFUSED ${entry.page} ${entry.size}`)
    for (const failure of entry.failures) {
      console.log(`          ${failure}`)
    }
  }
}

console.log(`\n${saved.length} screenshots saved, ${refused.length} refused.\n`)

process.exitCode = refused.length === 0 ? 0 : 1
