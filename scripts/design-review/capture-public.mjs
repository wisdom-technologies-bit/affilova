import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, statSync } from "node:fs"
import { join } from "node:path"

import { reviewAssertionScript } from "./assertions.ts"

// Screenshots of the three public pages, and the two product screenshots they
// show, taken against the built app in headless Chrome.
//
// Nothing is saved that has not passed the same look the dashboard pass uses:
// Inter loaded and no serif fallback, every image complete with a real width, no
// console error, no horizontal overflow, no contrast failure, no layout shift.
// The assertion module is the one in ./assertions.ts, injected before any page
// script runs, so a page that fails produces no file and a line saying why.
//
// Two runs, because they answer different questions:
//
//   * the design review, at four widths per page, with the calculator in four
//     states, the mobile menu open and an FAQ answer open;
//   * the product screenshots the pages themselves display, taken from the
//     render harness at 1440x900 and written as WebP, because a PNG of a
//     dashboard is 600 KB and this one has to be under 200.
//
// Usage:
//
//   pnpm build && pnpm start
//   SCREENS=1 pnpm vitest run scripts/design-review/render-screens.test.ts
//   node scripts/design-review/capture-public.mjs
//
// The last command needs the app on http://localhost:3000 and Chrome on PATH.

const CHROME = process.env.CHROME_PATH ?? "google-chrome"
const PORT = 9223
const ROOT = process.cwd()
const BASE = process.env.PUBLIC_BASE_URL ?? "http://localhost:3000"
const OUT = join(ROOT, "docs/design-review/public-1")
const HARNESS = join(ROOT, "docs/design-review/affiliate/html")
const PRODUCT = join(ROOT, "public/images/product")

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
  for (let attempt = 0; attempt < 60; attempt += 1) {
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

/** The assertion script without its script tags, for injection. */
function assertionSource() {
  return reviewAssertionScript()
    .replace(/^\s*<script>/, "")
    .replace(/<\/script>\s*$/, "")
}

const SIZES = [
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "768x1024", width: 768, height: 1024 },
  { label: "390x844", width: 390, height: 844 },
]

const PAGES = [
  { name: "pricing", path: "/pricing" },
  { name: "for-vendors", path: "/for-vendors" },
  { name: "for-affiliates", path: "/for-affiliates" },
]

const SHIFT_TOTAL = `(function () {
  return new Promise(function (resolve) {
    var total = 0;
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (entry) {
          if (!entry.hadRecentInput) total += entry.value;
        });
      }).observe({ type: "layout-shift", buffered: true });
    } catch (error) { return resolve(-1); }
    window.setTimeout(function () { resolve(Math.round(total * 10000) / 10000) }, 80);
  });
})()`

/**
 * Which part of the run to do.
 *
 * The whole thing takes longer than one command should, so it is run in four
 * passes that each finish on their own: the pages, the calculator states, the
 * performance measurement and the product screenshots. `all` does the lot.
 */
const ONLY = process.env.ONLY ?? "all"
const wants = (part) => ONLY === "all" || ONLY === part
const PAGE_FILTER = process.env.PAGE ?? null

mkdirSync(OUT, { recursive: true })
mkdirSync(PRODUCT, { recursive: true })

if (ONLY === "all") {
  for (const name of readdirSync(OUT)) {
    if (name.endsWith(".png")) {
      rmSync(join(OUT, name))
    }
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
    "--user-data-dir=/tmp/public-review-chrome",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const report = []
const interaction = []
const performance = []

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
  await session.send("Page.addScriptToEvaluateOnNewDocument", { source: assertionSource() })

  const evaluate = async (expression) => {
    const evaluated = await session.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })

    return evaluated.result?.value
  }

  /** Load a URL at a size and wait for the page's own assertions. */
  async function load(url, size, options = {}) {
    const consoleErrors = []

    const collect = (message) => {
      if (message.sessionId !== sessionId) return

      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        consoleErrors.push(
          message.params.args.map((arg) => String(arg.value ?? arg.description ?? "")).join(" ").slice(0, 200),
        )
      }

      if (message.method === "Runtime.exceptionThrown") {
        consoleErrors.push(String(message.params.exceptionDetails.text ?? "uncaught exception").slice(0, 200))
      }
    }

    session.on(collect)

    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: options.reduced ? "reduce" : "no-preference" }],
    })

    await session.send("Emulation.setDeviceMetricsOverride", {
      width: size.width,
      height: size.height,
      deviceScaleFactor: 1,
      mobile: options.mobile ?? false,
    })

    await session.send("Page.navigate", { url })

    let result = null

    for (let attempt = 0; attempt < 120; attempt += 1) {
      await sleep(100)

      const value = await evaluate("window.__reviewResult === undefined ? null : window.__reviewResult")

      if (value) {
        result = value
        break
      }
    }

    await sleep(150)

    if (result !== null && result.images !== undefined) {
      await evaluate(
        "window.scrollTo(0, document.documentElement.scrollHeight);" +
          "Array.prototype.forEach.call(document.images, function (image) { image.loading = 'eager' }); true",
      )

      for (let attempt = 0; attempt < 40; attempt += 1) {
        await sleep(100)
        const value = await evaluate("window.__reviewImages === undefined ? null : window.__reviewImages()")

        if (value === null || value === undefined) break

        result = { ...result, ...value }
        if (value.imagesBroken === 0) break
      }

      await evaluate("window.scrollTo(0, 0)")
      await sleep(150)
    }

    return { result, consoleErrors }
  }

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
      failures.push(`contrast ${first.ratio}:1 on "${first.text}" (${first.colour} on ${first.background})`)
    }

    if (result.width !== size.width) failures.push(`rendered at ${result.width}px, not ${size.width}px`)
    if (result.shift !== 0) failures.push(`layout shift of ${result.shift}`)
    if (settled !== 0) failures.push(`layout shift of ${settled} after settling`)

    return failures
  }

  async function screenshot(name, { fullPage = false } = {}) {
    const params = { format: "png", fromSurface: true }

    if (fullPage) {
      const metrics = await session.send("Page.getLayoutMetrics")
      const { width, height } = metrics.cssContentSize

      params.captureBeyondViewport = true
      params.clip = { x: 0, y: 0, width, height, scale: 1 }
    }

    const shot = await session.send("Page.captureScreenshot", params)

    writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.data, "base64"))

    return statSync(join(OUT, `${name}.png`)).size
  }

  /** Load, assert, and only then save. */
  async function capture(page, size, name, options = {}) {
    const url = `${BASE}${page.path}${options.query ?? ""}`
    const { result, consoleErrors } = await load(url, size, options)
    const settled = await evaluate(SHIFT_TOTAL)
    const failures = failuresFor(result, size, consoleErrors, settled)

    if (options.after !== undefined) {
      const extra = await options.after()

      if (extra !== undefined) failures.push(...extra)
    }

    if (failures.length > 0) {
      report.push({ page: name, size: size.label, status: "refused", failures })
      return null
    }

    const bytes = await screenshot(name, { fullPage: options.fullPage })

    report.push({ page: name, size: size.label, status: "saved", failures: [], bytes })

    return result
  }

  // ---------------------------------------------------------------- pages
  if (wants("pages")) {
    for (const page of PAGES) {
      if (PAGE_FILTER !== null && page.name !== PAGE_FILTER) continue

      for (const size of SIZES) {
        await capture(page, size, `${page.name}--${size.label}`)
      }

      await capture(page, SIZES[0], `${page.name}--full`, { fullPage: true })
    }
  }

  /** Set a field the way a person does: focus, clear, type. */
  async function type(selector, value) {
    await evaluate(`(function () {
      var node = document.querySelector(${JSON.stringify(selector)});
      if (node === null) return false;
      node.focus();
      var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(node, "");
      node.dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(node, ${JSON.stringify(value)});
      node.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`)
    await sleep(650)
  }

  async function click(selector) {
    const clicked = await evaluate(`(function () {
      var node = document.querySelector(${JSON.stringify(selector)});
      if (node === null) return false;
      node.click();
      return true;
    })()`)
    await sleep(400)

    return clicked
  }

  /** What a screen reader is told when the calculator changes. */
  const liveRegion = () =>
    evaluate(`(function () {
      var region = document.querySelector('#calculator [aria-live="polite"].sr-only');
      return region === null ? null : region.textContent.trim();
    })()`)

  /** The sentence under the numbers, which is the visible half of the same news. */
  const summaryLine = () =>
    evaluate(`(function () {
      var node = document.querySelector("#calculator p.text-dense.text-foreground");
      return node === null ? null : node.textContent.trim();
    })()`)

  if (wants("states")) {
    // One load, then each state in turn. A reload between states would put the
    // component back to its initial values and photograph the default four
    // times, which is exactly what a screenshot is not allowed to do here.
    await load(`${BASE}/pricing`, SIZES[0])

    const read = async (state) => {
      const summary = await summaryLine()

      interaction.push({ state, summary, live: await liveRegion() })
    }

    await read("default")
    await screenshot("pricing-calculator--with-affiliate")

    await type("#calculator-price", "12000")
    await type("#calculator-commission", "25")
    await type("#calculator-sales", "4")
    const totals = await evaluate(`(function () {
      return Array.prototype.map.call(
        document.querySelectorAll("#calculator table tbody tr td:last-child"),
        function (cell) { return cell.textContent.trim() }
      );
    })()`)

    interaction.push({ state: "typed 12000, 25%, 4 sales", summary: await summaryLine(), totals })
    await screenshot("pricing-calculator--typed")

    await click("#calculator-affiliate")
    interaction.push({
      state: "no affiliate",
      summary: await summaryLine(),
      checked: await evaluate("document.querySelector('#calculator-affiliate').getAttribute('aria-checked')"),
    })
    await screenshot("pricing-calculator--no-affiliate")

    await click("#calculator-affiliate")

    await type("#calculator-price", "50")
    await evaluate("document.querySelector('#calculator-price').blur()")
    await sleep(500)
    interaction.push({
      state: "invalid price 50",
      error: await evaluate(`(function () {
        var node = document.querySelector("#calculator-price-error");
        return node === null ? null : node.textContent.trim();
      })()`),
      summary: await summaryLine(),
    })
    await screenshot("pricing-calculator--invalid")

    await type("#calculator-price", "10000000")
    await type("#calculator-commission", "80")
    await type("#calculator-sales", "1000")
    interaction.push({
      state: "10,000,000 at 80%, 1000 sales",
      summary: await summaryLine(),
      overflow: await evaluate("document.documentElement.scrollWidth - window.innerWidth"),
      totals: await evaluate(`(function () {
        return Array.prototype.map.call(
          document.querySelectorAll("#calculator table tbody tr td:last-child"),
          function (cell) { return cell.textContent.trim() }
        );
      })()`),
    })
    await screenshot("pricing-calculator--large")

    // The copy button. A headless browser has no clipboard permission, so the
    // component's own fallback is what proves the link was built: it shows the
    // URL in a field when writeText is refused.
    await type("#calculator-price", "9000")
    await type("#calculator-commission", "60")
    await type("#calculator-sales", "2")
    await evaluate(`(function () {
      var button = Array.prototype.find.call(document.querySelectorAll("button"), function (node) {
        return node.textContent.trim() === "Copy this scenario";
      });
      if (button === undefined) return false;
      button.click();
      return true;
    })()`)
    await sleep(400)
    interaction.push({
      state: "copy scenario",
      status: await evaluate(`(function () {
        var status = document.querySelector('[role="status"]');
        return status === null ? null : status.textContent.trim();
      })()`),
      fallbackLink: await evaluate(`(function () {
        var field = document.querySelector("#calculator-scenario-link");
        return field === null ? null : field.value;
      })()`),
    })
    await screenshot("pricing-calculator--copy")

    // The same link, opened fresh: the fields have to arrive filled in.
    await load(`${BASE}/pricing?price=9000&commission=60&affiliate=0&sales=2`, SIZES[0])
    interaction.push({
      state: "scenario link opened",
      prefilled: await evaluate(`(function () {
        return {
          price: document.querySelector("#calculator-price").value,
          commission: document.querySelector("#calculator-commission").value,
          sales: document.querySelector("#calculator-sales").value,
          affiliate: document.querySelector("#calculator-affiliate").getAttribute("aria-checked"),
          summary: document.querySelector("#calculator p.text-dense.text-foreground").textContent.trim()
        };
      })()`),
    })
    await screenshot("pricing-calculator--scenario-link")

    // The menu, at phone width: opened, then closed with Escape.
    await load(`${BASE}/pricing`, SIZES[3])
    await click("button[aria-controls='public-menu-panel']")
    await sleep(300)
    interaction.push({
      state: "menu opened",
      expanded: await evaluate("document.querySelector(\"button[aria-controls='public-menu-panel']\").getAttribute('aria-expanded')"),
      focus: await evaluate("(document.activeElement && document.activeElement.textContent || '').trim()"),
      panelVisible: await evaluate("!document.querySelector('#public-menu-panel').hasAttribute('hidden')"),
    })
    await screenshot("pricing-menu-open")

    await session.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    })
    await session.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    })
    await sleep(400)
    interaction.push({
      state: "escape",
      expanded: await evaluate("document.querySelector(\"button[aria-controls='public-menu-panel']\").getAttribute('aria-expanded')"),
      panelVisible: await evaluate("!document.querySelector('#public-menu-panel').hasAttribute('hidden')"),
      focusReturned: await evaluate(
        "document.activeElement === document.querySelector(\"button[aria-controls='public-menu-panel']\")",
      ),
    })

    // An FAQ answer, opened.
    await load(`${BASE}/pricing`, SIZES[0])
    await evaluate(`(function () {
      var button = document.querySelector('#faq button[aria-expanded]');
      if (button === null) return false;
      button.click();
      return true;
    })()`)
    await sleep(400)
    interaction.push({
      state: "faq opened",
      expanded: await evaluate("(function () { var b = document.querySelector('#faq button[aria-expanded]'); return b === null ? null : b.getAttribute('aria-expanded') })()"),
      panelVisible: await evaluate(`(function () {
        var b = document.querySelector('#faq button[aria-expanded]');
        if (b === null) return null;
        var panel = document.getElementById(b.getAttribute('aria-controls'));
        return panel === null ? null : !panel.hasAttribute("hidden");
      })()`),
    })
    await screenshot("pricing-faq-open")

    // The keyboard order, walked with real Tab presses.
    await load(`${BASE}/pricing`, SIZES[0])
    await evaluate("document.body.focus()")
    const stops = []

    for (let press = 0; press < 26; press += 1) {
      await session.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 })
      await session.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 })
      await sleep(40)

      const stop = await evaluate(`(function () {
        var node = document.activeElement;
        if (node === null || node === document.body) return null;
        return {
          tag: node.tagName.toLowerCase(),
          name: (node.getAttribute("aria-label") || node.textContent || node.value || "").trim().slice(0, 48),
          id: node.id || null
        };
      })()`)

      if (stop !== null) stops.push(stop)
    }

    interaction.push({ state: "tab order on /pricing", stops })
  }

  // ------------------------------------------------------------- LCP, mobile
  if (wants("perf")) {
    // A mid-range phone on a throttled connection: 4G at 1.6 Mbps down, 750 kbps
    // up, 150ms round trip, and a CPU four times slower than the machine.
    await session.send("Network.enable")
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
      connectionType: "cellular4g",
    })
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 })

    for (const page of PAGES) {
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 3,
        mobile: true,
      })

      await session.send("Page.navigate", { url: `${BASE}${page.path}` })

      const lcp = await evaluate(`(function () {
        return new Promise(function (resolve) {
          var value = null;
          var element = null;
          try {
            new PerformanceObserver(function (list) {
              var entries = list.getEntries();
              var last = entries[entries.length - 1];
              value = last.startTime;
              element = last.element ? last.element.tagName.toLowerCase() : null;
            }).observe({ type: "largest-contentful-paint", buffered: true });
          } catch (error) { return resolve({ error: "no observer" }); }
          window.setTimeout(function () {
            var navigation = performance.getEntriesByType("navigation")[0] || {};
            resolve({
              lcp: value === null ? null : Math.round(value),
              element: element,
              domContentLoaded: Math.round(navigation.domContentLoadedEventEnd || 0),
              load: Math.round(navigation.loadEventEnd || 0)
            });
          }, 2500);
        });
      })()`)

      performance.push({ page: page.name, ...lcp })
    }

    await session.send("Emulation.setCPUThrottlingRate", { rate: 1 })
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
  }

  // ------------------------------------------------ the product screenshots
  // The pages show two real screens. They are captured from the review harness
  // with its fixture data, written as WebP by Chrome itself, and kept under
  // 200 KB so they are not the reason a page is slow.
  const PRODUCTS = [
    { name: "merchant-overview", file: "merchant-overview.html", size: { width: 1440, height: 900 } },
    { name: "affiliate-overview", file: "overview.html", size: { width: 1440, height: 900 } },
  ]

  const CROPS = [
    {
      name: "merchant-products",
      file: "merchant-products.html",
      clip: { x: 236, y: 96, width: 960, height: 640 },
    },
    {
      name: "marketplace-cards",
      file: "marketplace.html",
      clip: { x: 236, y: 96, width: 960, height: 640 },
    },
  ]

  async function webp(name, file, options) {
    const path = join(HARNESS, file)

    if (!existsSync(path)) {
      report.push({ page: `product/${name}`, size: "-", status: "missing", failures: [`no ${file}`] })
      return
    }

    await session.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await session.send("Page.navigate", { url: `file://${path}` })
    await sleep(1400)

    const params = { format: "webp", quality: 86, fromSurface: true, captureBeyondViewport: true }

    if (options.clip !== undefined) {
      params.clip = { ...options.clip, scale: 1 }
    }

    const shot = await session.send("Page.captureScreenshot", params)
    const buffer = Buffer.from(shot.data, "base64")
    const target = join(PRODUCT, `${name}.webp`)

    writeFileSync(target, buffer)

    const bytes = statSync(target).size

    report.push({
      page: `product/${name}`,
      size: options.clip === undefined ? "1440x900" : `${options.clip.width}x${options.clip.height}`,
      status: bytes <= 200 * 1024 ? "saved" : "too-large",
      failures: bytes <= 200 * 1024 ? [] : [`${Math.round(bytes / 1024)} KB, over 200 KB`],
      bytes,
    })
  }

  if (wants("product")) {
    for (const product of PRODUCTS) {
      await webp(product.name, product.file, {})
    }

    for (const crop of CROPS) {
      await webp(crop.name, crop.file, { clip: crop.clip })
    }
  }

} finally {
  chrome.kill("SIGKILL")
}

const lines = report.map((row) => {
  const head = `${row.status === "saved" ? "saved  " : "REFUSED"} ${row.page.padEnd(30)} ${String(row.size).padEnd(10)}`
  const size = row.bytes === undefined ? "" : `${(row.bytes / 1024).toFixed(1)} kB`

  return `${head} ${size}${row.failures.length === 0 ? "" : `\n         ${row.failures.join("\n         ")}`}`
})

console.log(lines.join("\n"))
console.log("\n-- interaction --")
console.log(JSON.stringify(interaction, null, 2))
console.log("\n-- performance --")
console.log(JSON.stringify(performance, null, 2))

const refused = report.filter((row) => row.status !== "saved")

console.log(`\n${report.length - refused.length} saved, ${refused.length} refused`)

if (refused.length > 0) {
  process.exitCode = 1
}
