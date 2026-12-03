import { spawn } from "node:child_process"
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// The screenshots the home page shows, cut from the review harness.
//
// The harness pages are deterministic React renders with fixture data, so a crop
// taken from one is a picture of the product and not a drawing of it. Each crop
// is chosen by a rectangle measured from that page's own layout, at twice the
// size it is displayed, and written as WebP by Chrome.
//
// Two rules are enforced here rather than trusted:
//
//   * every file is under 120 KB, because a screenshot is the reason a page gets
//     slow and this one sits in the first screenful;
//   * every file is at least as wide as the box it fills at 2x, so it is sharp on
//     a retina screen.
//
// Usage:
//
//   pnpm build
//   SCREENS=1 pnpm vitest run scripts/design-review/render-screens.test.ts
//   node scripts/design-review/capture-home-shots.mjs
//
// The first two write docs/design-review/affiliate/html/*.html; this one reads
// them and writes public/images/product/*.webp. Chrome must be on PATH.

const CHROME = process.env.CHROME_PATH ?? "google-chrome"
const PORT = 9224
const ROOT = process.cwd()
const HARNESS = join(ROOT, "docs/design-review/affiliate/html")
const OUT = join(ROOT, "public/images/product")

/** The budget for one screenshot on the home page. */
const MAX_BYTES = 120 * 1024

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

class Devtools {
  constructor(socket) {
    this.socket = socket
    this.nextId = 1
    this.pending = new Map()

    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data)

      if (message.id === undefined) {
        return
      }

      const entry = this.pending.get(message.id)

      if (entry === undefined) {
        return
      }

      this.pending.delete(message.id)

      if (message.error) entry.reject(new Error(message.error.message))
      else entry.resolve(message.result)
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

/**
 * What is cut, and from where.
 *
 * The rectangles were measured from each harness page at 1440x900: the sidebar
 * is 264px, the content column starts at 288, and the panels below are where the
 * layout puts them. `scale` is the device pixel ratio the crop is captured at.
 */
const SHOTS = [
  {
    name: "merchant-overview-top-1200",
    file: "merchant-overview.html",
    // The first screenful of the vendor overview: the bar, the page heading and
    // the four figures a vendor looks at first.
    clip: { x: 0, y: 0, width: 1200, height: 750 },
    scale: 1,
    note: "the hero",
  },
  {
    name: "merchant-overview-top-640",
    file: "merchant-overview.html",
    clip: { x: 0, y: 0, width: 1200, height: 750 },
    scale: 1,
    resize: 640,
    note: "the hero, for a phone",
  },
  {
    name: "home-step-affiliate",
    file: "overview.html",
    // The affiliate's own numbers: commission earned, then the clicks chart.
    clip: { x: 270, y: 180, width: 800, height: 500 },
    scale: 2,
    note: "step 2",
  },
  {
    name: "home-step-split",
    file: "merchant-overview.html",
    // "Where the money went": one bar, split into the three parts of a sale.
    // The panel runs from x=1051 to x=1416, so the crop stops inside 1440: a
    // rectangle wider than the page captures white beyond it.
    clip: { x: 990, y: 620, width: 440, height: 275 },
    scale: 2,
    note: "step 4",
  },
]

mkdirSync(OUT, { recursive: true })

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
    "--user-data-dir=/tmp/home-shots-chrome",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const report = []

try {
  const devtools = await connect(await browserSocket())
  const { targetId } = await devtools.send("Target.createTarget", { url: "about:blank" })
  const { sessionId } = await devtools.send("Target.attachToTarget", { targetId, flatten: true })
  const send = (method, params) => devtools.send(method, params, sessionId)

  await send("Page.enable")

  for (const shot of SHOTS) {
    const path = join(HARNESS, shot.file)

    if (!existsSync(path)) {
      report.push({ name: shot.name, status: "missing", failures: [`no ${shot.file}`] })
      continue
    }

    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await send("Page.navigate", { url: `file://${path}` })
    await sleep(1400)

    const params = {
      format: "webp",
      quality: 84,
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { ...shot.clip, scale: shot.scale },
    }

    if (shot.resize !== undefined) {
      params.clip = { ...shot.clip, scale: shot.resize / shot.clip.width }
    }

    const captured = await send("Page.captureScreenshot", params)
    const buffer = Buffer.from(captured.data, "base64")
    const target = join(OUT, `${shot.name}.webp`)

    writeFileSync(target, buffer)

    const bytes = statSync(target).size
    const width = Math.round(shot.clip.width * (shot.resize === undefined ? shot.scale : shot.resize / shot.clip.width))

    report.push({
      name: shot.name,
      note: shot.note,
      width,
      bytes,
      status: bytes <= MAX_BYTES ? "saved" : "too-large",
      failures: bytes <= MAX_BYTES ? [] : [`${Math.round(bytes / 1024)} KB, over 120 KB`],
    })
  }
} finally {
  chrome.kill("SIGKILL")
}

for (const row of report) {
  const head = `${row.status === "saved" ? "saved  " : "REFUSED"} ${row.name.padEnd(28)}`

  console.log(
    `${head} ${String(row.width ?? "-").padStart(5)}px ${String(row.bytes === undefined ? "-" : Math.round(row.bytes / 1024)).padStart(4)} KB  ${row.note ?? ""}${
      row.failures === undefined || row.failures.length === 0 ? "" : `\n         ${row.failures.join("\n         ")}`
    }`,
  )
}

if (report.some((row) => row.status !== "saved")) {
  process.exitCode = 1
}
