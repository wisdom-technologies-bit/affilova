import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// The shared shell, on all four hosts.
//
// The shell is one frame with one set of rules, and the four apps differ only in
// the list of sections and the label above it. These tests render the real
// AppShell for each app and check the rules that must hold for every one of
// them:
//
//   * one navigation list, with every section present and its own icon;
//   * exactly one section marked as the current one, marked with aria-current
//     and a filled icon rather than colour alone;
//   * a skip link that reaches the main region;
//   * the account menu with an initials disc, and the app switcher, both of
//     which are the only controls in the frame;
//   * nothing that advertises: no upgrade card, no promo.

const navigation = vi.hoisted(() => ({ pathname: "/" }))

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  redirect: vi.fn(),
}))

import { AppShell } from "./app-shell"
import { SHELL_NAVIGATION, type ShellApp } from "./navigation"
import type { AccountSummary } from "@/lib/identity/account-summary"

// The switcher builds a URL per app from the public host map, so the test
// environment has to look like a deployed one.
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

  navigation.pathname = "/"
})

const USER: AccountSummary = {
  userId: "user-1",
  displayName: "Ada Obi",
  email: "ada@example.com",
  roles: [
    { role: "customer", status: "active" },
    { role: "affiliate", status: "active" },
    { role: "vendor", status: "active" },
    { role: "admin", status: "active" },
  ],
}

const APPS: readonly ShellApp[] = ["affiliate", "merchant", "account", "admin"]

function render(app: ShellApp): string {
  return renderToStaticMarkup(
    createElement(AppShell, {
      app,
      roles: ["customer", "affiliate", "vendor", "admin"],
      user: USER,
      children: createElement("p", null, "The page"),
    }),
  )
}

function sectionLinks(markup: string): string[] {
  return [...markup.matchAll(/<a[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map((match) =>
    (match[1] ?? "").replace(/<[^>]*>/g, "").trim(),
  )
}

describe("the shared shell on every host", () => {
  for (const app of APPS) {
    describe(app, () => {
      const nav = SHELL_NAVIGATION[app]

      it("renders the frame once, with the page inside it", () => {
        const markup = render(app)

        expect(markup.match(/<main\b/g) ?? []).toHaveLength(1)
        expect(markup).toContain("The page")
        expect(markup).toContain('href="#main-content"')
      })

      it("lists every section, each with an icon and its label", () => {
        const markup = render(app)

        for (const item of nav.items) {
          expect(markup).toContain(`>${item.label}<`)
          expect(markup).toContain(`href="${item.path}"`)
        }

        // One svg per section, in the sidebar and again in the drawer.
        const icons = (markup.match(/<svg\b/g) ?? []).length
        expect(icons).toBeGreaterThanOrEqual(nav.items.length)
      })

      it("marks exactly the first section as current at the root", () => {
        // Every app opens on its own first section: Overview for three of them,
        // Purchases for the account app.
        expect(sectionLinks(render(app))).toEqual([nav.items[0].label])
      })

      it("carries the app switcher and the account menu, and no promotion", () => {
        const markup = render(app)

        expect(markup).toContain("Ada Obi")
        expect(markup).toContain("AO")
        expect(markup).toContain("Open account menu")
        expect(markup.toLowerCase()).not.toContain("upgrade")
        expect(markup.toLowerCase()).not.toContain("go pro")
      })
    })
  }

  it("marks the current section from the visible path, on every app", () => {
    for (const app of APPS) {
      const nav = SHELL_NAVIGATION[app]
      const second = nav.items[1]

      navigation.pathname = second.path

      expect(sectionLinks(render(app))).toEqual([second.label])
    }
  })

  it("marks nothing when the path belongs to no section", () => {
    navigation.pathname = "/somewhere-else"

    expect(sectionLinks(render("affiliate"))).toEqual([])
  })
})

describe("the shell frame", () => {
  it("puts the page on the subtle surface and keeps the sidebar white", () => {
    const markup = render("affiliate")

    expect(markup).toContain("bg-surface-subtle")
    expect(markup).toContain("lg:pl-sidebar")
    expect(markup).toContain("lg:w-sidebar")
    expect(markup).toContain("border-r border-border")
  })

  it("keeps the 64px topbar with one hairline", () => {
    const markup = render("affiliate")

    expect(markup).toContain("h-topbar")
    expect(markup).toContain("border-b border-border")
  })

  it("gives the sidebar rows a 44px target, a 20px mark and the feature gradient when current", () => {
    const markup = render("affiliate")

    expect(markup).toContain("min-h-control-md")
    // The pill is the dark feature gradient token, never a flat colour and never
    // a gradient written by hand (components/ds/tokens-only.test.ts checks the
    // second half of that).
    expect(markup).toContain("bg-feature-gradient text-white")
    expect(markup).toContain("rounded-full")
    expect(markup).toContain('width="20" height="20"')
  })

  it("names the app in the topbar, and the section too on a phone", () => {
    const markup = render("affiliate")

    // The chip is the app, present at every width from sm up.
    expect(markup).toContain(">Affiliate</span>")
    // The section title is in the bar only below lg, where the sidebar is a drawer.
    expect(markup).toContain("lg:hidden")
  })

  it("keeps the account menu in the topbar and the app switcher in the sidebar", () => {
    const markup = render("affiliate")

    const header = markup.slice(markup.indexOf("<header"), markup.indexOf("</header>"))
    const aside = markup.slice(markup.indexOf("<aside"), markup.indexOf("</aside>"))

    expect(header).toContain("Open account menu")
    expect(header).not.toContain("Switch app")
    expect(aside).toContain("Switch app")
    expect(aside).not.toContain("Open account menu")
  })

  it("puts the app switcher in a quiet tinted panel at the foot of the sidebar", () => {
    const markup = render("affiliate")

    expect(markup).toContain("bg-tint-neutral-bg")
  })
})
