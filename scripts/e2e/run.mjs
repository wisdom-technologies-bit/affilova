#!/usr/bin/env node
// The end-to-end runner.
//
// One command that brings the whole stack up in the right order, runs Playwright
// against it, and tears it down:
//
//   1. read .env.e2e (never a real .env file)
//   2. start the fake Paystack and the fake Brevo on their fixed ports
//   3. start the local Supabase stack and apply every migration
//   4. build the app and start it, pointed at the fakes by the guarded seam
//   5. wait until the app answers /api/health
//   6. run Playwright
//   7. stop everything, whatever happened
//
// Two stack modes:
//   --stack=supabase  (default) the Supabase CLI. Needs Docker. What CI uses.
//   --stack=native    a local Postgres plus the GoTrue and PostgREST binaries,
//                     for a sandbox with no Docker.
//
// Nothing here prints a key, a token or an address.

import { spawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const ROOT = process.cwd()
const args = new Set(process.argv.slice(2))
const STACK = process.argv.find((value) => value.startsWith("--stack="))?.split("=")[1] ?? "supabase"
const SKIP_BUILD = args.has("--skip-build")
const SKIP_STACK = args.has("--skip-stack")

const children = []

/** A minimal dotenv parser, matching tests/e2e/support/env.ts. */
function parseDotenv(source) {
  const values = {}

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()

    if (line === "" || line.startsWith("#")) {
      continue
    }

    const separator = line.indexOf("=")

    if (separator <= 0) {
      continue
    }

    const key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1)
    }

    values[key] = value
  }

  return values
}

function loadEnv() {
  const local = join(ROOT, ".env.e2e")
  const example = join(ROOT, ".env.e2e.example")
  const path = existsSync(local) ? local : example

  return parseDotenv(readFileSync(path, "utf8"))
}

// Cloudflare's published test keys: the sitekey always passes in a real browser
// and the secret always validates on the server call. They are the only Turnstile
// keys an end-to-end run may use, and they are the same two values the example
// file carries. Recorded in docs/e2e.md, from
// https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA"
const TURNSTILE_TEST_SECRET_KEY = "1x0000000000000000000000000000000AA"

const env = loadEnv()

if (env.E2E_MODE !== "1") {
  console.error("run: .env.e2e must set E2E_MODE=1, or the app will talk to the real providers")
  process.exit(1)
}

// Three more refusals, because the cost of being wrong here is a real charge.
// A live key, a real Supabase project or a public app URL in an E2E environment
// means the file on disk is not the file this runner was written for.
if (env.PAYSTACK_SECRET_KEY !== undefined && !env.PAYSTACK_SECRET_KEY.startsWith("sk_test_")) {
  console.error("run: PAYSTACK_SECRET_KEY in .env.e2e must be an sk_test_ key")
  process.exit(1)
}

if (env.SUPABASE_SERVICE_ROLE_KEY !== undefined && env.NEXT_PUBLIC_SUPABASE_URL !== undefined) {
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL

  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(supabaseUrl)) {
    console.error("run: NEXT_PUBLIC_SUPABASE_URL in .env.e2e must point at a local stack")
    process.exit(1)
  }
}

if (env.NEXT_PUBLIC_APP_ENV === "production") {
  console.error("run: NEXT_PUBLIC_APP_ENV in .env.e2e must not be production")
  process.exit(1)
}

// The Turnstile keys are the other half of the same rule: a real sitekey or a
// real secret in an end-to-end run is a live challenge in front of every form and
// a real redemption against Cloudflare's production service. Only Cloudflare's
// published test pair is accepted, and it is forced into the app below so a stale
// local .env.e2e cannot point the run at a live widget.
for (const [name, expected] of [
  ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", TURNSTILE_TEST_SITE_KEY],
  ["TURNSTILE_SECRET_KEY", TURNSTILE_TEST_SECRET_KEY],
]) {
  const configured = env[name]

  if (configured !== undefined && configured !== "" && configured !== expected) {
    console.error(
      `run: ${name} in .env.e2e must be Cloudflare's test key (${expected}) or unset. ` +
        "See https://developers.cloudflare.com/turnstile/troubleshooting/testing/",
    )
    process.exit(1)
  }

  env[name] = expected
}

const appPort = env.E2E_APP_PORT ?? "3000"
const appUrl = (env.NEXT_PUBLIC_APP_URL ?? `http://127.0.0.1:${appPort}`).replace(/\/+$/, "")

function log(message) {
  process.stdout.write(`run: ${message}\n`)
}

/** Spawn a child, remembering it so the teardown can stop it. */
function start(command, commandArgs, options = {}) {
  const child = spawn(command, commandArgs, {
    cwd: ROOT,
    env: { ...process.env, ...env, ...(options.env ?? {}) },
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
  })

  children.push(child)

  return child
}

/** Wait for a condition, with a deadline and a useful failure. */
async function waitFor(description, check, timeoutMs) {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    try {
      if (await check()) {
        return
      }
    } catch {
      // Not ready yet.
    }

    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  throw new Error(`timed out waiting for ${description}`)
}

/** The fake servers, started first so the app never reaches the real ones. */
async function startFakes() {
  log("starting the fake providers")

  const child = start(process.execPath, [join(ROOT, "scripts", "e2e", "fakes-entry.mjs")], {
    capture: true,
  })

  const ready = await new Promise((resolve, reject) => {
    let buffer = ""
    const timer = setTimeout(() => reject(new Error("the fake providers did not report ready")), 30_000)

    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString()
      const line = buffer.split("\n").find((candidate) => candidate.includes('"ready":true'))

      if (line !== undefined) {
        clearTimeout(timer)
        resolve(line)
      }
    })
    child.stderr.on("data", (chunk) => {
      process.stderr.write(chunk)
    })
    child.on("exit", (code) => {
      clearTimeout(timer)
      reject(new Error(`the fake providers exited with ${code}`))
    })
  })

  const parsed = JSON.parse(ready)
  log(`the fake providers are up: paystack ${parsed.paystack}, brevo ${parsed.brevo}`)
}

/** The local Supabase stack, and its migrations. */
async function startSupabase() {
  log("starting the local Supabase stack (this needs Docker)")

  const up = start("npx", ["-y", "supabase@latest", "start"], { capture: false })

  await new Promise((resolve, reject) => {
    up.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`supabase start exited with ${code}`))))
  })

  log("applying every migration with supabase db reset")
  const reset = start("npx", ["-y", "supabase@latest", "db", "reset"])

  await new Promise((resolve, reject) => {
    reset.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`supabase db reset exited with ${code}`))))
  })
}

/**
 * The no-Docker path: a local Postgres plus the two binaries.
 *
 * This is the sandbox fallback described in docs/e2e.md. It expects Postgres to
 * be running and the binaries to be on PATH as AUTH_BIN and POSTGREST_BIN.
 */
async function startNative() {
  const authBin = process.env.AUTH_BIN
  const postgrestBin = process.env.POSTGREST_BIN

  if (authBin === undefined || postgrestBin === undefined) {
    throw new Error(
      "the native stack needs AUTH_BIN and POSTGREST_BIN. Use --stack=supabase, or see docs/e2e.md.",
    )
  }

  log("starting the native stack (Postgres, GoTrue, PostgREST)")

  start(authBin, [], { env: { GOTRUE_API_HOST: "127.0.0.1", PORT: "54321" } })
  start(postgrestBin, [], { env: { PGRST_SERVER_PORT: "54322" } })

  await waitFor(
    "the auth service",
    async () => (await fetch("http://127.0.0.1:54321/health")).ok,
    60_000,
  )
  await waitFor(
    "the REST service",
    async () => (await fetch("http://127.0.0.1:54322/")).ok,
    60_000,
  )
}

/** Build and start the app, then wait until it answers. */
async function startApp() {
  if (!SKIP_BUILD) {
    log("building the app")
    const build = start("pnpm", ["build"])

    await new Promise((resolve, reject) => {
      build.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`pnpm build exited with ${code}`))))
    })
  }

  log(`starting the app on ${appUrl}`)
  start("pnpm", ["start", "--port", appPort])

  await waitFor(
    "the app to answer /api/health",
    async () => {
      const response = await fetch(`${appUrl}/api/health`)

      if (!response.ok) {
        return false
      }

      const body = await response.json()

      return body.ok === true
    },
    120_000,
  )

  log("the app is up")
}

/** Run Playwright and return its exit code. */
async function runPlaywright() {
  log("running Playwright")

  const runner = start("npx", ["playwright", "test", ...process.argv.slice(2).filter((a) => !a.startsWith("--stack=") && !a.startsWith("--skip"))])

  return new Promise((resolve) => {
    runner.on("exit", (code) => resolve(code ?? 1))
  })
}

/** Stop everything, newest first. */
async function teardown() {
  for (const child of children.reverse()) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM")
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 500))
}

let exitCode = 1

try {
  await startFakes()

  if (!SKIP_STACK) {
    if (STACK === "native") {
      await startNative()
    } else {
      await startSupabase()
    }
  }

  await startApp()
  exitCode = await runPlaywright()
} catch (error) {
  const message = error instanceof Error ? error.message : "unknown error"
  console.error(`run: ${message}`)
  exitCode = 1
} finally {
  log("stopping everything")
  await teardown()
}

process.exit(exitCode)
