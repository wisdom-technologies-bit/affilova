import { spawn } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// Take the review screenshots, and refuse to take one that fails a check.
//
// The order is the point. Chrome is driven over the DevTools protocol (with the
// WebSocket that is built into Node, so there is no new dependency), the page is
// given an exact viewport, the page's own assertion script reports what it found,
// and only a page that passes every assertion is captured. A page with a fallback
// font, a broken image, a console error, a contrast failure, horizontal overflow
// or a layout shift produces no file at all, and this script says which assertion
// failed and on which element.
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
//
// Three checks are new in this pass and each one is reported rather than assumed:
//
//   * Cumulative layout shift is measured twice: once while the entrance
//     animations are still running and once after they have settled. Both have to
//     be zero, which is what proves the count-up and the card rise move nothing.
//   * The same page is loaded again with `prefers-reduced-motion: reduce`, and the
//     animations the browser reports are listed. Under reduce there must be none
//     with a real duration.
//   * The tab order of a page is walked with real Tab presses, and each stop is
//     reported with its accessible name, so the keyboard proof in the report is
//     the order a keyboard actually produces rather than the order the markup
//     suggests.

const CHROME = process.env.CHROME_PATH ?? "google-chrome"
const PORT = 9222
const ROOT = process.cwd()
const OUT = join(ROOT, "docs/design-review/visual-pass-5")

/** The pages that are captured, and where the renderer wrote them. */
const AFFILIATE = join(ROOT, "docs/design-review/affiliate/html")

const PAGES = [
  // The marketplace, in its five states: loaded, narrowed by a filter, waiting,
  // with nothing matching, and after a failed read.
  { name: "marketplace", file: join(AFFILIATE, "marketplace.html") },
  { name: "marketplace-filtered", file: join(AFFILIATE, "marketplace-filtered.html") },
  { name: "marketplace-loading", file: join(AFFILIATE, "marketplace-loading.html") },
  { name: "marketplace-empty", file: join(AFFILIATE, "marketplace-empty.html") },
  { name: "marketplace-whole-empty", file: join(AFFILIATE, "marketplace-whole-empty.html") },
  { name: "marketplace-error", file: join(AFFILIATE, "marketplace-error.html") },
  // The two dialogs the marketplace opens, each over the grid it belongs to.
  { name: "marketplace-access-dialog", file: join(AFFILIATE, "marketplace-access-dialog.html") },
  { name: "marketplace-link-dialog", file: join(AFFILIATE, "marketplace-link-dialog.html") },
  // My links, in its four states.
  { name: "my-links", file: join(AFFILIATE, "my-links.html") },
  { name: "my-links-empty", file: join(AFFILIATE, "my-links-empty.html") },
  { name: "my-links-loading", file: join(AFFILIATE, "my-links-loading.html") },
  { name: "my-links-error", file: join(AFFILIATE, "my-links-error.html") },
]

/** The two pages that also get a full-page screenshot at 1440 wide. */
const FULL_PAGE = [
  { name: "marketplace-full", file: join(AFFILIATE, "marketplace.html") },
  { name: "my-links-full", file: join(AFFILIATE, "my-links.html") },
]

/** The pages whose tab order is walked and reported. */
const TAB_ORDER = [
  { name: "marketplace", file: join(AFFILIATE, "marketplace.html"), stops: 40 },
  { name: "marketplace-filtered", file: join(AFFILIATE, "marketplace-filtered.html"), stops: 26 },
  { name: "my-links", file: join(AFFILIATE, "my-links.html"), stops: 34 },
  { name: "marketplace-access-dialog", file: join(AFFILIATE, "marketplace-access-dialog.html"), stops: 24 },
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

    // A flattened session carries its id beside the method.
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
function failuresFor(result, size, consoleErrors, settled) {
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

  // Once during the entrance animations, once after they settle.
  if (result.shift !== 0) failures.push(`layout shift of ${result.shift} during the entrance`)
  if (settled !== 0) failures.push(`layout shift of ${settled} after the animations settled`)

  return failures
}

/** The layout shift a page has accumulated, measured now. */
const SHIFT_TOTAL = `(function () {
  return new Promise(function (resolve) {
    var total = 0
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (entry) {
          if (!entry.hadRecentInput) total += entry.value
        })
      }).observe({ type: "layout-shift", buffered: true })
    } catch (error) {
      return resolve(-1)
    }
    window.setTimeout(function () { resolve(Math.round(total * 10000) / 10000) }, 60)
  })
})()`

/** Every animation the browser is running, with its name and duration. */
const ANIMATIONS = `(function () {
  return document.getAnimations().map(function (animation) {
    var timing = animation.effect && animation.effect.getComputedTiming ? animation.effect.getComputedTiming() : {}
    return {
      name: animation.animationName || animation.transitionProperty || "unknown",
      duration: typeof timing.duration === "number" ? Math.round(timing.duration * 100) / 100 : -1
    }
  })
})()`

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
    "--user-data-dir=/tmp/design-review-chrome-4",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const report = []
const motionReport = []
const tabReport = []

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

  /** Load a page at a size, with or without the motion preference. */
  async function load(page, size, reduced) {
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }],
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

    // A page taller than the viewport has images with loading="lazy" that the
    // browser has honestly not fetched yet, and an unfetched image is not a
    // broken one. Scroll to the foot so every image is given its chance, ask for
    // them all to load eagerly, and then poll until the browser has finished:
    // the check that no image is broken has to be made against an image the
    // browser actually tried to load. A file that is genuinely missing settles
    // as complete with no width, so the check still catches it.
    if (result !== null && result.images !== undefined) {
      await session.send("Runtime.evaluate", {
        expression:
          "window.scrollTo(0, document.documentElement.scrollHeight);" +
          "Array.prototype.forEach.call(document.images, function (image) { image.loading = 'eager' });" +
          "true",
      })

      for (let attempt = 0; attempt < 40; attempt += 1) {
        await sleep(100)

        const images = await session.send("Runtime.evaluate", {
          expression: "window.__reviewImages === undefined ? null : window.__reviewImages()",
          returnByValue: true,
        })
        const value = images.result?.value

        if (value === null || value === undefined) {
          break
        }

        result = { ...result, ...value }

        if (value.imagesBroken === 0) {
          break
        }
      }

      await session.send("Runtime.evaluate", { expression: "window.scrollTo(0, 0)" })
      await sleep(120)
    }

    return result
  }

  async function evaluate(expression) {
    const evaluated = await session.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })

    return evaluated.result?.value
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

      const result = await load(page, size, false)
      const settled = await evaluate(SHIFT_TOTAL)
      const failures = failuresFor(result, size, consoleErrors, settled)

      if (failures.length > 0) {
        report.push({ page: page.name, size: size.label, status: "refused", failures })
        continue
      }

      if (page.scrollTo !== undefined) {
        await session.send("Runtime.evaluate", {
          expression: `(function () {
            var node = document.querySelector(${JSON.stringify(page.scrollTo)})
            if (node === null) return false
            var top = node.getBoundingClientRect().top + window.scrollY - 16
            window.scrollTo(0, Math.max(0, top))
            return true
          })()`,
          returnByValue: true,
        })
        await sleep(120)
      }

      const shot = await session.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      })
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
        shift: settled,
      })
    }

    // The same page once more, with the person's motion preference on.
    const size = SIZES[0]
    await load(page, size, true)

    const animations = (await evaluate(ANIMATIONS)) ?? []
    const running = animations.filter((animation) => animation.duration > 1)
    const shift = await evaluate(SHIFT_TOTAL)

    motionReport.push({
      page: page.name,
      animations: animations.length,
      running: running.map((animation) => `${animation.name} ${animation.duration}ms`),
      shift,
    })
  }

  // A full-page screenshot of each overview at 1440 wide.
  for (const page of FULL_PAGE) {
    const size = SIZES[0]
    const result = await load(page, size, false)

    if (result === null) {
      report.push({ page: page.name, size: size.label, status: "missing", failures: ["no result"] })
      continue
    }

    const metrics = await session.send("Page.getLayoutMetrics")
    const width = Math.min(metrics.contentSize.width, size.width)
    const height = Math.ceil(metrics.contentSize.height)

    const shot = await session.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 },
    })
    const target = join(OUT, `${page.name}--${width}x${height}.png`)

    writeFileSync(target, Buffer.from(shot.data, "base64"))

    report.push({
      page: page.name,
      size: `${width}x${height}`,
      status: "saved",
      failures: [],
      bytes: statSync(target).size,
      fonts: result.fontFaces,
      images: result.images.filter((image) => image.rendered).length,
      hidden: result.imagesHidden,
      contrast: result.contrastCount,
      gradient: result.onGradient,
      shift: await evaluate(SHIFT_TOTAL),
    })
  }

  // The keyboard proof: walk the tab order of a page and report where focus
  // lands on each press. A static page has no script, so this reads the real
  // document order rather than a simulation of it.
  for (const page of TAB_ORDER) {
    await load(page, SIZES[0], false)

    const stops = []

    for (let step = 0; step < page.stops; step += 1) {
      await session.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 })
      await session.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 })
      await sleep(40)

      const stop = await evaluate(`(function () {
        var node = document.activeElement
        if (node === null || node === document.body) return null
        var label = node.getAttribute("aria-label") || ""
        var text = (node.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 48)
        return {
          tag: node.tagName.toLowerCase(),
          role: node.getAttribute("role") || "",
          label: label,
          text: text,
          inDialog: node.closest('[role="dialog"]') !== null
        }
      })()`)

      if (stop !== null) stops.push(stop)
    }

    tabReport.push({ page: page.name, stops })
  }

} finally {
  chrome.kill("SIGKILL")
}

const lines = report.map((row) => {
  const detail =
    row.failures.length === 0
      ? `  ${row.fonts} Inter face(s), ${row.images} image(s) rendered (${row.hidden} hidden), ${row.contrast} contrast failure(s), ${row.gradient} run(s) on a gradient, CLS ${row.shift}, ${Math.round(row.bytes / 1024)} KB`
      : `  ${row.failures.join("; ")}`

  return `${row.status.padEnd(9)} ${row.page.padEnd(26)} ${row.size.padEnd(9)}${detail}`
})

process.stdout.write(`\n${lines.join("\n")}\n`)

// The keyboard proof: where focus lands on each Tab press, in order.
for (const row of tabReport) {
  const stops = row.stops.map(
    (stop, index) =>
      `  ${String(index + 1).padStart(2)}. ${stop.tag}${stop.role === "" ? "" : `[${stop.role}]`}${stop.inDialog ? " (in dialog)" : ""} ${stop.label === "" ? stop.text : stop.label}`,
  )

  process.stdout.write(`\nTab order, ${row.page}:\n${stops.join("\n")}\n`)
}

const refused = report.filter((row) => row.status !== "saved")
const moved = motionReport.filter((row) => row.running.length > 0 || row.shift !== 0)

if (refused.length > 0) {
  process.stdout.write(`\n${refused.length} capture(s) refused.\n`)
  process.exitCode = 1
} else if (moved.length > 0) {
  process.stdout.write(`\n${moved.length} page(s) still animate or shift under reduced motion.\n`)
  process.exitCode = 1
} else {
  process.stdout.write(
    `\n${report.length} screenshots saved, every assertion passed, and no page animates or shifts under reduced motion.\n`,
  )
}
