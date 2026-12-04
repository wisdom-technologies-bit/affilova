import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

process.env.NEXT_PUBLIC_APP_ENV = "production"
process.env.NEXT_PUBLIC_APP_URL = "https://affilova.example.com"
process.env.NEXT_PUBLIC_HOST_PUBLIC = "affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_AFFILIATE = "affiliates.affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_MERCHANT = "merchants.affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_ACCOUNT = "account.affilova.vercel.app"
process.env.NEXT_PUBLIC_HOST_ADMIN = "admin.affilova.vercel.app"
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co"
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key"

import AboutPage from "../app/about/page"
import ContactPage from "../app/contact/page"
import HowItWorksPage from "../app/how-it-works/page"

// The shell, and the cleanup that came with it.
//
// Three pages were built before components/public existed and carried their own
// header and footer: a logo, a nav, a sign-in link, a grid of legal links. Each
// was a slightly different header, and each was another place for the site's
// navigation to drift. They now render the shared shell and keep every other line
// of their content.
//
// The cleanup checks are here too, because they are the same kind of fact: a
// thing that used to be in the repository and is not any more, which no
// screenshot would catch.

const ROOT = join(__dirname, "..")

function render(page: () => ReturnType<typeof createElement> | React.ReactElement): string {
  return renderToStaticMarkup(createElement(page as never))
}

const SWAPPED = [
  { name: "how-it-works", path: "/how-it-works", page: HowItWorksPage, file: "app/how-it-works/page.tsx" },
  { name: "about", path: "/about", page: AboutPage, file: "app/about/page.tsx" },
  { name: "contact", path: "/contact", page: ContactPage, file: "app/contact/page.tsx" },
] as const

describe.each(SWAPPED)("$name", ({ path, page, file }) => {
  const html = render(page)
  const source = readFileSync(join(ROOT, file), "utf8")

  it("renders the shared header and footer, once each", () => {
    expect((html.match(/<header[\s>]/g) ?? []).length).toBe(1)
    expect((html.match(/<footer[\s>]/g) ?? []).length).toBe(1)
    expect((html.match(/<main[\s>]/g) ?? []).length).toBe(1)
  })

  it("still has the skip link and the shared footer's columns", () => {
    expect(html).toContain("Skip to main content")
    expect(html).toContain("All legal policies")
    expect(html).toContain("Marketplace")
  })

  it("marks the current page wherever the header links to it", () => {
    // The header's nav is five pages; About and Contact live in the footer, so a
    // page outside the nav correctly marks nothing. What must never happen is a
    // page marking a link that is not itself.
    const marked = [...html.matchAll(/<a[^>]*aria-current="page"[^>]*>/g)].map((match) => match[0])

    for (const anchor of marked) {
      expect(anchor, anchor).toContain(`href="${path}"`)
    }

    const inNav = ["/how-it-works", "/pricing", "/for-vendors", "/for-affiliates", "/marketplace", "/"]

    if (inNav.includes(path)) {
      expect(marked.length).toBeGreaterThan(0)
    }
  })

  it("has no header or footer markup of its own", () => {
    expect(source).not.toContain("<header")
    expect(source).not.toContain("<footer")
    expect(source).not.toContain("GlobalFooter")
    expect(source).toContain("PublicShell")
  })
})

describe("the how-it-works body", () => {
  const source = readFileSync(join(ROOT, "app/how-it-works/HowItWorksClient.tsx"), "utf8")

  it("keeps its content and its own nav list is gone", () => {
    expect(source).toContain("How Affilova works")
    expect(source).not.toContain("NAV_LINKS")
    expect(source).not.toContain("<main")
  })
})

/** A source file with its comments removed, so a comment may name what was removed. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ")
}

describe("the root layout", () => {
  const source = withoutComments(readFileSync(join(ROOT, "app/layout.tsx"), "utf8"))

  it("states the product plainly", () => {
    expect(source.toLowerCase()).not.toContain("premier")
    expect(source.toLowerCase()).not.toContain("competitive")
  })

  it("takes its address from configuration, not from a literal", () => {
    expect(source).toContain("metadataBase")
    expect(source).toContain('appUrl("public", "/")')
    expect(source).not.toContain("affilova.vercel.app")
  })

  it("keeps the font and the theme colour", () => {
    expect(source).toContain("Inter")
    expect(source).toContain("theme-color")
  })
})

describe("the client wrapper", () => {
  const source = readFileSync(join(ROOT, "app/ClientWrapper.tsx"), "utf8")

  it("keeps the loading indicator", () => {
    expect(source).toContain("GlobalLoadingIndicator")
    expect(source).toContain("Suspense")
  })

  it("has no console call and no badge effect", () => {
    expect(source).not.toMatch(/console\.\w+\(/)
    expect(source).not.toContain("removeV0Badge")
    expect(source).not.toContain("querySelector")
  })
})

describe("the sitemap", () => {
  it("lists the home page", async () => {
    const { default: sitemap } = await import("../app/sitemap")
    const entries = await sitemap()
    const home = entries.find((entry) => new URL(entry.url).pathname === "/")

    expect(home, "the home page is not in the sitemap").toBeDefined()
  })
})

describe("the deleted assets", () => {
  const REMOVED = [
    "public/affiliate-dashboard-earnings-tracking-professional.jpg",
    "public/affiliate-marketing-.jpg",
    "public/professional-affiliate-marketing-dashboard-with-gr.jpg",
    "public/vendor-dashboard-analytics-green-professional-inte.jpg",
    "public/placeholder-user.jpg",
    "public/placeholder.jpg",
    "public/placeholder.svg",
  ]

  it("are gone from the repository", () => {
    for (const file of REMOVED) {
      expect(existsSync(join(ROOT, file)), file).toBe(false)
    }
  })

  it("keeps the files that are still used", () => {
    for (const file of [
      "public/googleee408b8fe7ac2d9a.html",
      "public/icon-192.png",
      "public/icon-512.png",
      "public/icon-maskable-512.png",
    ]) {
      expect(existsSync(join(ROOT, file)), file).toBe(true)
    }
  })

  it("are not referenced anywhere in the source", () => {
    const roots = ["app", "components", "lib", "tests", "emails", "scripts", "docs"]
    const extensions = [".ts", ".tsx", ".css", ".json", ".md", ".mjs"]
    const references: string[] = []

    const walk = (directory: string) => {
      for (const entry of readdirSync(join(ROOT, directory))) {
        const path = join(directory, entry)
        const absolute = join(ROOT, path)

        if (statSync(absolute).isDirectory()) {
          walk(path)
          continue
        }

        if (!extensions.some((extension) => path.endsWith(extension))) {
          continue
        }

        // This file names every removed asset, so it is the one place allowed to.
        if (path === "tests/public-shell.test.ts") {
          continue
        }

        const source = readFileSync(absolute, "utf8")

        for (const file of REMOVED) {
          const name = file.replace("public/", "")
          if (source.includes(name)) {
            references.push(`${relative(ROOT, absolute)} -> ${name}`)
          }
        }
      }
    }

    for (const directory of roots) {
      walk(directory)
    }

    expect(references).toEqual([])
  })
})
