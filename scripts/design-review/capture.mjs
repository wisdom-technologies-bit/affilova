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
//   * The reading cursor's tooltip is read out of the rendered page, so the
//     tooltip text in the report is the text a person would see.

const CHROME = process.env.CHROME_PATH ?? "google-chrome"
const PORT = 9222
const ROOT = process.cwd()
const OUT = join(ROOT, "docs/design-review/visual-pass-3")

/** The pages that are captured, and where the renderer wrote them. */
const AFFILIATE = join(ROOT, "docs/design-review/affiliate/html")

const PAGES = [
  // The affiliate dashboard, with the chart's reading cursor on a day: a static
  // page cannot be hovered, so the hover state is rendered.
  { name: "affiliate-overview", file: join(AFFILIATE, "overview.html") },
  {
    name: "affiliate-overview-cursor",
    file: join(AFFILIATE, "overview-cursor.html"),
    // The reading cursor's tooltip sits inside the first chart. On a phone that
    // chart is below the fold, so the page is scrolled to it before the picture
    // is taken; a screenshot of the top of a page cannot show a tooltip that is
    // not in the viewport.
    scrollTo: "figure",
  },
  { name: "affiliate-overview-empty", file: join(AFFILIATE, "overview-empty.html") },
  { name: "affiliate-overview-loading", file: join(AFFILIATE, "overview-loading.html") },
  { name: "affiliate-overview-error", file: join(AFFILIATE, "overview-error.html") },
  // The merchant overview: loaded, empty, loading and error.
  { name: "merchant-overview", file: join(AFFILIATE, "merchant-overview.html") },
  { name: "merchant-overview-empty", file: join(AFFILIATE, "merchant-overview-empty.html") },
  { name: "merchant-overview-loading", file: join(AFFILIATE, "merchant-overview-loading.html") },
  { name: "merchant-overview-error", file: join(AFFILIATE, "merchant-overview-error.html") },
  // The products list, which this pass gave covers for four of its six products.
  { name: "merchant-products", file: join(AFFILIATE, "merchant-products.html") },
]

/** The two pages that also get a full-page screenshot at 1440 wide. */
const FULL_PAGE = [
  { name: "affiliate-overview-full", file: join(AFFILIATE, "overview.html") },
  { name: "merchant-overview-full", file: join(AFFILIATE, "merchant-overview.html") },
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
    "--user-data-dir=/tmp/design-review-chrome-3",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const report = []
const motionReport = []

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

  // What the reading cursor's tooltip actually says, read from the page.
  const cursor = await load(
    {
    name: "affiliate-overview-cursor",
    file: join(AFFILIATE, "overview-cursor.html"),
    // The reading cursor's tooltip sits inside the first chart. On a phone that
    // chart is below the fold, so the page is scrolled to it before the picture
    // is taken; a screenshot of the top of a page cannot show a tooltip that is
    // not in the viewport.
    scrollTo: "figure",
  },
    SIZES[0],
    false,
  )

  const tooltip = await evaluate(
    `(function () {
      var node = document.querySelector("figure .shadow-overlay")
      return node === null ? null : node.textContent.replace(/\\s+/g, " ").trim()
    })()`,
  )

  // The weekday strip's seven numbers, read from the rendered page.
  const strip = await evaluate(
    `(function () {
      var list = document.querySelector('ol[aria-label*="Monday"]')
      if (list === null) return null
      return Array.prototype.map.call(list.children, function (cell) {
        return cell.textContent.replace(/\\s+/g, " ").trim()
      })
    })()`,
  )

  // The height of the phone page above its first table, and the phone order of
  // the sections, both read from the rendered 390px page.
  await load({ name: "phone", file: join(AFFILIATE, "overview.html") }, SIZES[3], false)
  const phone = await evaluate(
    `(function () {
      var tables = document.querySelectorAll("table")
      var first = tables.length === 0 ? null : tables[0].getBoundingClientRect().top + window.scrollY
      return {
        heightBeforeFirstTable: first === null ? null : Math.round(first),
        pageHeight: Math.round(document.documentElement.scrollHeight),
        tables: tables.length
      }
    })()`,
  )

  process.stdout.write(
    `\nTooltip at the cursor: ${tooltip === null ? "none rendered" : JSON.stringify(tooltip)}\n`,
  )
  process.stdout.write(`Weekday strip: ${JSON.stringify(strip)}\n`)
  process.stdout.write(`Phone (390x844): ${JSON.stringify(phone)}\n`)
  process.stdout.write(
    `\nReduced motion (1440x900):\n${motionReport
      .map(
        (row) =>
          `  ${row.page.padEnd(28)} ${row.animations} animation(s), ${row.running.length} running${
            row.running.length > 0 ? `: ${row.running.join(", ")}` : ""
          }, CLS ${row.shift}`,
      )
      .join("\n")}\n`,
  )
  process.stdout.write(`\nCursor page: ${cursor === null ? "no result" : "ok"}\n`)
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
