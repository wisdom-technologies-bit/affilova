import { spawn } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// The keyboard and accessible-name proof for the dialogs, in a real browser.
//
// A static page cannot answer the question this checks. Radix names a dialog at
// runtime: its Root generates the title and description ids, DialogTitle and
// DialogDescription print them, and the panel points aria-labelledby and
// aria-describedby at them once those have mounted. A page rendered to markup has
// none of that, which is exactly how the bug this pass fixes went unnoticed.
//
// So this mounts the two real marketplace dialogs in the real app, in Chrome, and
// asks the browser:
//
//   * does the panel have an accessible name, and does aria-labelledby point at
//     an element that is in the document and has words in it;
//   * does it have a description, or say it has none;
//   * does Tab stay inside the dialog, and does the walk reach the close button
//     and the panel's own controls;
//   * does Escape close it, and does focus come back to the button that opened it;
//   * does the panel's Cancel button close it, and does focus come back there too.
//
// It needs a route to mount the dialogs on, and no route is committed for this.
// The script writes `app/dialog-a11y-proof/page.tsx` itself, builds the app,
// serves it, does its work, then kills the server and deletes the file. Nothing it
// creates is left behind, and `git status` after a run is clean.
//
// It builds rather than running `next dev` because the development server ships a
// Content-Security-Policy without `unsafe-eval`, so React never hydrates and a
// button that opens a dialog does nothing. A production build is also closer to
// what a person actually loads.
//
//   node scripts/design-review/dialog-a11y.mjs
//
// Chrome is driven over the DevTools protocol with the WebSocket built into Node,
// so this adds no dependency. CHROME_PATH overrides the binary.

const CHROME = process.env.CHROME_PATH ?? "google-chrome"
const PORT = 3210
const DEVTOOLS_PORT = 9223
const ROOT = process.cwd()
const ROUTE = "app/dialog-a11y-proof"
const ROUTE_FILE = join(ROOT, ROUTE, "page.tsx")

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const PAGE = `"use client"

// Written by scripts/design-review/dialog-a11y.mjs and deleted by it. It exists
// only while that script runs: it is the route the two dialogs are mounted on so
// the browser can be asked what their accessible names actually are.

import { useState } from "react"

import { AccessRequestDialog } from "@/components/affiliate/access-request-dialog"
import { LinkCreationDialog } from "@/components/affiliate/link-creation-dialog"
import type { MarketplaceItem } from "@/lib/affiliate/read-types"

const ITEM: MarketplaceItem = {
  productId: "44444444-4444-4444-8444-444444444401",
  slug: "calm-notebook",
  title: "The Calm Notebook",
  shortDescription: "A lay-flat notebook for people who think on paper.",
  coverPublicId: null,
  vendorName: "Ada Press",
  categorySlug: "ebooks",
  priceKobo: 850_000,
  commissionBps: 2_500,
  affiliateApproval: "approval",
  myAccess: "none",
  myLinkCount: 0,
}

export default function DialogA11yPage() {
  const [open, setOpen] = useState<"access" | "link" | null>(null)

  return (
    <main className="p-8">
      <h1 className="text-h1 text-foreground">Dialog accessibility</h1>

      <div className="mt-6 flex gap-3">
        <button
          id="open-access"
          type="button"
          onClick={() => setOpen("access")}
          className="focus-ring inline-flex min-h-control-md items-center rounded-control bg-brand-600 px-4 text-dense font-medium text-background"
        >
          Open access dialog
        </button>
        <button
          id="open-link"
          type="button"
          onClick={() => setOpen("link")}
          className="focus-ring inline-flex min-h-control-md items-center rounded-control border border-border-control bg-background px-4 text-dense font-medium text-foreground"
        >
          Open link dialog
        </button>
      </div>

      <AccessRequestDialog
        item={open === "access" ? ITEM : null}
        coverUrl={null}
        onClose={() => setOpen(null)}
        onRequested={() => undefined}
      />

      <LinkCreationDialog
        item={open === "link" ? ITEM : null}
        coverUrl={null}
        onClose={() => setOpen(null)}
      />
    </main>
  )
}
`

/** A minimal DevTools client, as capture.mjs has one. */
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

async function waitFor(check, label, attempts = 120) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      if (await check()) {
        return true
      }
    } catch {
      // Not ready yet.
    }

    await sleep(250)
  }

  throw new Error(`timed out waiting for ${label}`)
}

async function browserSocket() {
  return waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${DEVTOOLS_PORT}/json/version`)

    if (!response.ok) {
      return null
    }

    const body = await response.json()

    return body.webSocketDebuggerUrl ?? null
  }, "Chrome").then(async () => {
    const response = await fetch(`http://127.0.0.1:${DEVTOOLS_PORT}/json/version`)
    const body = await response.json()

    return body.webSocketDebuggerUrl
  })
}

const ENV = {
  NEXT_PUBLIC_APP_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://affilova.example.com",
  NEXT_PUBLIC_HOST_PUBLIC: "affilova.example.com",
  NEXT_PUBLIC_HOST_AFFILIATE: "affiliates.affilova.example.com",
  NEXT_PUBLIC_HOST_MERCHANT: "merchants.affilova.example.com",
  NEXT_PUBLIC_HOST_ACCOUNT: "account.affilova.example.com",
  NEXT_PUBLIC_HOST_ADMIN: "admin.affilova.example.com",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
  NEXT_PUBLIC_COOKIE_DOMAIN: "",
}

mkdirSync(join(ROOT, ROUTE), { recursive: true })
writeFileSync(ROUTE_FILE, PAGE)

let devLog = ""

function run(command, args, env) {
  const child = spawn(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  })

  child.stdout.on("data", (chunk) => {
    devLog += String(chunk)
  })
  child.stderr.on("data", (chunk) => {
    devLog += String(chunk)
  })

  return child
}

const build = run("pnpm", ["build"], ENV)

await new Promise((resolve, reject) => {
  build.on("exit", (code) =>
    code === 0 ? resolve() : reject(new Error(`next build exited with ${code}`)),
  )
})

const dev = run("pnpm", ["exec", "next", "start", "-p", String(PORT)], ENV)

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--disable-background-networking",
    "--disable-extensions",
    `--remote-debugging-port=${DEVTOOLS_PORT}`,
    "--user-data-dir=/tmp/dialog-a11y-chrome",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const results = []

function record(name, ok, detail, options = {}) {
  results.push({ name, ok, detail, known: options.known === true })
}

try {
  const url = `http://127.0.0.1:${PORT}/dialog-a11y-proof`

  await waitFor(async () => {
    const response = await fetch(url)

    return response.ok
  }, "the dev server", 240)

  const devtools = await (async () => {
    const socketUrl = await browserSocket()
    const socket = new WebSocket(socketUrl)

    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve)
      socket.addEventListener("error", () => reject(new Error("the DevTools socket failed")))
    })

    return new Devtools(socket)
  })()

  const { targetId } = await devtools.send("Target.createTarget", { url: "about:blank" })
  const { sessionId } = await devtools.send("Target.attachToTarget", { targetId, flatten: true })

  const send = (method, params) => devtools.send(method, params, sessionId)
  const consoleErrors = []

  devtools.on((message) => {
    if (message.sessionId !== sessionId) return

    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      consoleErrors.push(
        message.params.args.map((arg) => String(arg.value ?? arg.description ?? "")).join(" "),
      )
    }

    if (message.method === "Runtime.exceptionThrown") {
      consoleErrors.push(String(message.params.exceptionDetails.text ?? "uncaught exception"))
    }
  })

  await send("Page.enable")
  await send("Page.bringToFront")
  // Headless Chrome does not treat the page as focused, so a click does not move
  // focus to the button and Radix would restore focus to the body. This is what
  // makes the focus-return check measure the dialog rather than the harness.
  await send("Emulation.setFocusEmulationEnabled", { enabled: true })
  await send("Runtime.enable")
  await send("Accessibility.enable")
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })

  async function evaluate(expression) {
    const evaluated = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })

    return evaluated.result?.value
  }

  /** The name the browser gives the dialog, from the accessibility tree. */
  async function axName() {
    const tree = await send("Accessibility.getFullAXTree")
    const dialog = tree.nodes.find(
      (node) => node.role?.value === "dialog" && node.ignored !== true,
    )

    if (dialog === undefined) {
      return null
    }

    return {
      name: dialog.name?.value ?? "",
      description: dialog.description?.value ?? "",
    }
  }

  /** What the panel's own attributes say, and whether they resolve. */
  const RESOLVE = `(function () {
    var panel = document.querySelector('[role="dialog"]')
    if (panel === null) return null
    var labelId = panel.getAttribute("aria-labelledby") || ""
    var describeId = panel.getAttribute("aria-describedby") || ""
    var labelNode = labelId === "" ? null : document.getElementById(labelId)
    var describeNode = describeId === "" ? null : document.getElementById(describeId)
    return {
      labelId: labelId,
      labelText: labelNode === null ? null : (labelNode.textContent || "").trim(),
      labelTag: labelNode === null ? null : labelNode.tagName.toLowerCase(),
      describedId: describeId,
      describedText: describeNode === null ? null : (describeNode.textContent || "").trim(),
      hasClose: panel.querySelector('[type="button"]') !== null
    }
  })()`

  async function openDialog(buttonId) {
    // Focus the opener the way a keyboard user reaches it, then activate it. A
    // synthetic click does not move focus and a dispatched pointer press does not
    // move focus either in a headless window, so focus is set explicitly: the
    // point of this check is where focus goes when the panel closes, and that
    // starts from the button.
    const opened = await evaluate(`(function () {
      var node = document.getElementById(${JSON.stringify(buttonId)})
      if (node === null) return null
      node.focus()
      var focused = document.activeElement === node
      node.click()
      return { focused: focused, afterClick: document.activeElement === node }
    })()`)

    if (opened === null || opened.focused !== true) {
      throw new Error(`${buttonId} could not be focused`)
    }

    if (opened.afterClick !== true) {
      process.stdout.write(`\nnote: focus left ${buttonId} during the click\n`)
    }

    await waitFor(
      async () => (await evaluate(`document.querySelector('[role="dialog"]') !== null`)) === true,
      `the dialog opened by ${buttonId}`,
      40,
    )

    // Radix mounts the panel, then traps focus in it.
    await sleep(350)
  }

  async function pressTab(times) {
    const stops = []

    for (let step = 0; step < times; step += 1) {
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Tab",
        code: "Tab",
        windowsVirtualKeyCode: 9,
      })
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Tab",
        code: "Tab",
        windowsVirtualKeyCode: 9,
      })
      await sleep(60)

      stops.push(
        await evaluate(`(function () {
          var node = document.activeElement
          if (node === null || node === document.body) return null
          return {
            tag: node.tagName.toLowerCase(),
            label: node.getAttribute("aria-label") || "",
            text: (node.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 40),
            inDialog: node.closest('[role="dialog"]') !== null
          }
        })()`),
      )
    }

    return stops
  }

  for (const dialog of [
    { button: "open-access", label: "Request access", expect: "Request access" },
    { button: "open-link", label: "Get a link", expect: "Get a link" },
  ]) {
    await send("Page.navigate", { url })
    await waitFor(
      async () => (await evaluate(`document.getElementById(${JSON.stringify(dialog.button)}) !== null`)) === true,
      `${dialog.button} on the page`,
      80,
    )
    await sleep(400)

    await openDialog(dialog.button)

    const attributes = await evaluate(RESOLVE)
    const tree = await axName()

    record(
      `${dialog.label}: the panel has an aria-labelledby`,
      attributes !== null && attributes.labelId !== "",
      attributes === null ? "no panel" : `aria-labelledby="${attributes.labelId}"`,
    )

    record(
      `${dialog.label}: aria-labelledby resolves to a real element with words`,
      attributes !== null &&
        attributes.labelText !== null &&
        attributes.labelText.length > 0 &&
        attributes.labelText === dialog.expect,
      attributes === null
        ? "no panel"
        : `${attributes.labelTag ?? "missing"} "${attributes.labelText ?? ""}"`,
    )

    record(
      `${dialog.label}: the accessibility tree gives the dialog that name`,
      tree !== null && tree.name === dialog.expect,
      tree === null ? "no dialog node in the tree" : `name "${tree.name}"`,
    )

    record(
      `${dialog.label}: the panel is described`,
      attributes !== null &&
        attributes.describedId !== "" &&
        attributes.describedText !== null &&
        attributes.describedText.length > 0,
      attributes === null ? "no panel" : `aria-describedby="${attributes.describedId}"`,
    )

    record(
      `${dialog.label}: the tree carries the description`,
      tree !== null && tree.description.length > 0,
      tree === null ? "no dialog node in the tree" : `description "${tree.description.slice(0, 60)}"`,
    )

    const stops = await pressTab(12)
    const outside = stops.filter((stop) => stop !== null && stop.inDialog === false)
    const named = stops.filter((stop) => stop !== null && stop.inDialog === true)

    record(
      `${dialog.label}: Tab stays inside the dialog`,
      outside.length === 0,
      outside.length === 0
        ? `${named.length} of 12 stops inside the panel`
        : `${outside.length} stop(s) escaped the panel`,
    )

    record(
      `${dialog.label}: the walk reaches the panel's controls`,
      named.length >= 3,
      named
        .slice(0, 6)
        .map((stop) => `${stop.tag}${stop.label === "" ? ` "${stop.text}"` : ` "${stop.label}"`}`)
        .join(", "),
    )

    // Escape closes, and the panel puts focus back on the button that opened it.
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    })
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    })
    await sleep(500)

    const closed = await evaluate(`document.querySelector('[role="dialog"]') === null`)
    const active = await evaluate(`(function () {
      var node = document.activeElement
      if (node === null) return "none"
      return node.tagName.toLowerCase() + (node.id === "" ? "" : "#" + node.id)
    })()`)
    const returned = await evaluate(
      `document.activeElement !== null && document.activeElement.id === ${JSON.stringify(dialog.button)}`,
    )

    record(`${dialog.label}: Escape closes it`, closed === true, closed ? "closed" : "still open")
    record(
      `${dialog.label}: focus returns to the button that opened it`,
      returned === true,
      returned ? "focus on the opener" : `focus is on ${active}`,
    )

    // The second path out of a dialog: its own Cancel button, which unmounts the
    // panel the same way Escape does. A dialog that only returns focus on Escape is
    // a dialog that still drops a mouse user on <body>.
    await openDialog(dialog.button)

    const cancelled = await evaluate(`(function () {
      var panel = document.querySelector('[role="dialog"]')
      if (panel === null) return null
      var buttons = Array.prototype.slice.call(panel.querySelectorAll('button'))
      var cancel = buttons.filter(function (button) {
        return (button.textContent || '').trim() === 'Cancel'
      })[0]
      if (cancel === undefined) {
        return { clicked: false, names: buttons.map(function (button) {
          return (button.textContent || '').trim()
        }) }
      }
      cancel.click()
      return { clicked: true, names: [] }
    })()`)

    await sleep(500)

    const closedByCancel = await evaluate(`document.querySelector('[role="dialog"]') === null`)
    const afterCancel = await evaluate(`(function () {
      var node = document.activeElement
      if (node === null) return "none"
      return node.tagName.toLowerCase() + (node.id === "" ? "" : "#" + node.id)
    })()`)
    const returnedAfterCancel = await evaluate(
      `document.activeElement !== null && document.activeElement.id === ${JSON.stringify(dialog.button)}`,
    )

    record(
      `${dialog.label}: the Cancel button closes it`,
      cancelled !== null && cancelled.clicked === true && closedByCancel === true,
      cancelled === null
        ? "no panel"
        : cancelled.clicked === false
          ? `no Cancel button: ${JSON.stringify(cancelled.names)}`
          : closedByCancel
            ? "closed"
            : "still open",
    )
    record(
      `${dialog.label}: focus returns to the button that opened it after Cancel`,
      returnedAfterCancel === true,
      returnedAfterCancel ? "focus on the opener" : `focus is on ${afterCancel}`,
    )

    // The keyboard proof, written out in order.
    process.stdout.write(
      `\nTab order, ${dialog.label}:\n${stops
        .map(
          (stop, index) =>
            `  ${String(index + 1).padStart(2)}. ${
              stop === null
                ? "(nothing focused)"
                : `${stop.tag}${stop.inDialog ? " (in dialog)" : " (OUTSIDE)"} ${
                    stop.label === "" ? stop.text : stop.label
                  }`
            }`,
        )
        .join("\n")}\n`,
    )
  }

  record("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "))
} catch (error) {
  record("the run itself", false, String(error?.message ?? error))
  if (devLog !== "") {
    process.stdout.write(`\nnext dev said:\n${devLog.slice(-2000)}\n`)
  }
} finally {
  chrome.kill("SIGKILL")
  dev.kill("SIGKILL")
  await sleep(300)

  if (existsSync(ROUTE_FILE)) {
    rmSync(join(ROOT, ROUTE), { recursive: true, force: true })
  }
}

const width = Math.max(...results.map((row) => row.name.length))
const lines = results.map(
  (row) => `${row.ok ? "pass" : row.known ? "known" : "FAIL"}  ${row.name.padEnd(width)}  ${row.detail}`,
)

process.stdout.write(`\n${lines.join("\n")}\n`)

const failed = results.filter((row) => !row.ok && !row.known)

if (failed.length > 0) {
  process.stdout.write(`\n${failed.length} of ${results.length} checks failed.\n`)
  process.exitCode = 1
} else {
  process.stdout.write(`\n${results.length} checks passed.\n`)
}
