import { readFileSync } from "node:fs"
import { join } from "node:path"

import { beforeEach, describe, expect, it } from "vitest"

import { NAV_ICONS } from "./nav-icons"
import { SHELL_NAVIGATION, type ShellApp } from "./navigation"

// The server-to-client boundary of the shell.
//
// components/app-shell/app-shell.tsx is a server component. It hands the section
// list and the app list to Sidebar and Topbar, which are "use client"
// components. Anything in those props has to be serialisable: React refuses the
// render otherwise, with "Functions cannot be passed directly to Client
// Components unless you explicitly expose it by marking it with 'use server'".
//
// That is what broke production (Sentry AFFILOVA-4): every nav item carried
// `icon: IconComponent`, and a component is a function. renderToStaticMarkup
// does not cross that boundary, so the render tests in shell.test.ts passed
// while the real server failed on GET /hosts/affiliate/marketplace.
//
// These tests are the ones that would have failed. They check the data itself,
// not the markup:
//
//   1. every value in the navigation and switcher data is plain data that
//      survives a JSON round trip unchanged;
//   2. no module in this directory that the server draws the frame from may
//      declare a component or function type, or import the icon set;
//   3. the icon keys resolve, and every section still has its own mark.

const ROOT = process.cwd()
const SHELL_DIRECTORY = join(ROOT, "components/app-shell")

const APPS: readonly ShellApp[] = ["affiliate", "merchant", "account", "admin"]

const ROLES = ["customer", "affiliate", "vendor", "admin"] as const

// The switcher builds a URL per app from the public host map, so this suite has
// to look like a deployed environment, the same way shell.test.ts does.
beforeEach(() => {
  for (const [key, value] of Object.entries({
    NEXT_PUBLIC_APP_ENV: "production",
    NEXT_PUBLIC_APP_URL: "https://affilova.example.com",
    NEXT_PUBLIC_HOST_PUBLIC: "affilova.vercel.app",
    NEXT_PUBLIC_HOST_AFFILIATE: "affiliates.affilova.vercel.app",
    NEXT_PUBLIC_HOST_MERCHANT: "merchants.affilova.vercel.app",
    NEXT_PUBLIC_HOST_ACCOUNT: "account.affilova.vercel.app",
    NEXT_PUBLIC_HOST_ADMIN: "admin.affilova.vercel.app",
    NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    NEXT_PUBLIC_COOKIE_DOMAIN: "",
  })) {
    process.env[key] = value
  }
})

/**
 * The values React can carry across the boundary: primitives, arrays and plain
 * objects. A function, a symbol, a Map, a Set or a class instance is not one of
 * them, and React throws on the last three rather than silently dropping them.
 */
function nonSerialisable(value: unknown, path = "data"): string[] {
  if (value === null || value === undefined) {
    return []
  }

  const kind = typeof value

  if (kind === "string" || kind === "number" || kind === "boolean" || kind === "bigint") {
    return []
  }

  if (kind === "function") {
    return [`${path} is a function`]
  }

  if (kind === "symbol") {
    return [`${path} is a symbol`]
  }

  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => nonSerialisable(entry, `${path}[${index}]`))
  }

  if (kind === "object") {
    const prototype = Object.getPrototypeOf(value)

    if (prototype !== Object.prototype && prototype !== null) {
      return [`${path} is not a plain object (${prototype?.constructor?.name ?? "null prototype"})`]
    }

    return Object.entries(value as Record<string, unknown>).flatMap(([key, entry]) =>
      nonSerialisable(entry, `${path}.${key}`),
    )
  }

  return [`${path} is a ${kind}`]
}

/** The source of a file in the shell directory, with comments removed. */
function sourceWithoutComments(file: string): string {
  return readFileSync(join(SHELL_DIRECTORY, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n")
}

describe("the shell's data crosses the server-to-client boundary", () => {
  for (const app of APPS) {
    it(`${app}: the section list is plain data and survives a JSON round trip`, () => {
      const nav = SHELL_NAVIGATION[app]

      expect(nonSerialisable(nav)).toEqual([])
      expect(JSON.parse(JSON.stringify(nav))).toEqual(nav)
    })

    it(`${app}: the switcher list is plain data and survives a JSON round trip`, async () => {
      // Imported here, not at the top, because app-shell.tsx pulls in the client
      // components and their environment.
      const { switcherApps } = await import("./app-shell")
      const apps = switcherApps(app, ROLES)

      // The marketplace is always listed, so the list is never empty: a test
      // that passes on an empty list would prove nothing.
      expect(apps.length).toBeGreaterThan(0)
      expect(nonSerialisable(apps)).toEqual([])
      expect(JSON.parse(JSON.stringify(apps))).toEqual(apps)
    })
  }

  it("names every icon with a string key, and nothing else", () => {
    for (const app of APPS) {
      for (const item of SHELL_NAVIGATION[app].items) {
        expect(typeof item.icon, `${app} ${item.label}`).toBe("string")
      }
    }
  })

  it("resolves every key to an icon, and gives every section its own", () => {
    for (const app of APPS) {
      const keys = SHELL_NAVIGATION[app].items.map((item) => item.icon)

      // A section with no key would render nothing where its mark belongs.
      for (const key of keys) {
        expect(NAV_ICONS[key], `${app} ${key}`).toBeDefined()
      }

      // Two sections with the same mark are two sections a person cannot tell
      // apart at a glance. Each app has one section per key.
      expect(new Set(keys).size, `${app} shares an icon between sections`).toBe(keys.length)
    }
  })
})

describe("the shell's source keeps the boundary", () => {
  // The types that would put a component back into the navigation data.
  const COMPONENT_TYPE = /\b(?:IconComponent|ComponentType|LucideIcon|FunctionComponent|ElementType)\b/
  const FUNCTION_TYPE = /=>\s*(?:void|Promise|JSX|React)|\bFunction\b/
  const ICON_IMPORT = /from\s+"@\/components\/ds\/icons"/

  it("navigation.ts declares no component or function type", () => {
    const source = sourceWithoutComments("navigation.ts")

    expect(source.match(COMPONENT_TYPE)?.[0], "a component type in the section data").toBeUndefined()
    expect(source.match(FUNCTION_TYPE)?.[0], "a function type in the section data").toBeUndefined()
    expect(source.match(ICON_IMPORT)?.[0], "the section data imports the icon set").toBeUndefined()
  })

  it("app-shell.tsx declares no component type and imports no icon", () => {
    const source = sourceWithoutComments("app-shell.tsx")

    expect(source.match(COMPONENT_TYPE)?.[0], "a component type in the shell's data").toBeUndefined()
    expect(source.match(ICON_IMPORT)?.[0], "the shell imports the icon set").toBeUndefined()
  })

  it("passes only data to the client components it draws", () => {
    // The props Sidebar and Topbar may receive: a string, a list of plain
    // records, and the account summary. Anything else is a value that has to
    // survive the boundary, and a function does not.
    const ALLOWED: Record<string, readonly string[]> = {
      Sidebar: ["app", "label", "items", "apps"],
      Topbar: ["app", "label", "items", "user", "apps"],
    }

    const source = sourceWithoutComments("app-shell.tsx")

    for (const [component, allowed] of Object.entries(ALLOWED)) {
      const element = source.match(new RegExp(`<${component}\\b([\\s\\S]*?)/>`))

      expect(element, `<${component}> is not rendered`).not.toBeNull()

      const attributes = [...(element?.[1] ?? "").matchAll(/([a-zA-Z][a-zA-Z0-9]*)=/g)].map(
        (match) => match[1],
      )

      expect(attributes.length).toBeGreaterThan(0)
      expect([...new Set(attributes)].filter((name) => !allowed.includes(name))).toEqual([])
    }
  })

  it("keeps the icon set in the client module, behind a use client directive", () => {
    const source = readFileSync(join(SHELL_DIRECTORY, "nav-icons.ts"), "utf8")

    expect(source.startsWith('"use client"')).toBe(true)
    expect(source).toMatch(ICON_IMPORT)
    // The map is the only place a key becomes a component, so the type it is
    // declared with has to be the icon component type.
    expect(source).toMatch(/Record<NavIconKey, IconComponent>/)
  })
})
