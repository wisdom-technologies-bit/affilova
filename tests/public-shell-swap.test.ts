import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import AboutPage from "../app/about/page"
import ContactPage from "../app/contact/page"
import HowItWorksClient from "../app/how-it-works/HowItWorksClient"
import { PUBLIC_NAV_LINKS } from "../components/public/public-header"
import { LEGAL } from "../lib/site-config"

// The shell swap, and the cleanup that went with it.
//
// Three pages used to carry their own header and footer: how-it-works had a five
// item nav and a call to action, about had a green button pair and a four column
// footer, contact had a sign-in link and the global footer. They now sit in the
// public shell, which means one header, one main landmark, one nav, one footer
// and one aria-current per page, and the same legal column everywhere.
//
// The rest of this file is the proof for the deletions: a file that nothing
// references is deleted, and this test walks the repository to show that nothing
// does.

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APP_ENV = "production"
  process.env.NEXT_PUBLIC_APP_URL = "https://affilova.example"
  process.env.NEXT_PUBLIC_HOST_PUBLIC = "affilova.example"
  process.env.NEXT_PUBLIC_HOST_AFFILIATE = "affiliate.affilova.example"
  process.env.NEXT_PUBLIC_HOST_MERCHANT = "merchant.affilova.example"
  process.env.NEXT_PUBLIC_HOST_ACCOUNT = "account.affilova.example"
  process.env.NEXT_PUBLIC_HOST_ADMIN = "admin.affilova.example"
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co"
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key"
})

const ROOT = join(__dirname, "..")

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

const PAGES = [
  {
    name: "how-it-works",
    path: "/how-it-works",
    html: renderToStaticMarkup(createElement(HowItWorksClient)),
    keeps: "How Affilova works",
  },
  {
    name: "about",
    path: "/about",
    html: renderToStaticMarkup(createElement(AboutPage)),
    keeps: "About Affilova",
  },
  {
    name: "contact",
    path: "/contact",
    html: renderToStaticMarkup(createElement(ContactPage)),
    keeps: "Contact us",
  },
] as const

describe("the shell on how-it-works, about and contact", () => {
  for (const page of PAGES) {
    describe(page.name, () => {
      it("has one main landmark and one footer", () => {
        expect(count(page.html, "<main")).toBe(1)
        expect(count(page.html, "<footer")).toBe(1)
      })

      it("renders the header's two lists, with the mobile panel closed", () => {
        // The header draws the desktop list and the mobile panel, and the footer
        // draws its three columns. The panel is rendered with `hidden`, so when
        // it is closed only the desktop list is a landmark.
        expect(count(page.html, 'aria-label="Public pages"')).toBe(2)

        const panel = page.html.match(/<div[^>]*id="public-menu-panel"[^>]*>/)?.[0] ?? ""

        expect(panel).toContain("hidden")
        expect(page.html).toContain('aria-expanded="false"')
      })

      it("marks the current page on its own link, or marks nothing", () => {
        // contact is not one of the five header links: it lives in the footer, so
        // the header marks nothing there rather than marking the wrong page.
        const inHeader = PUBLIC_NAV_LINKS.some((link) => link.href === page.path)
        const marked = [...page.html.matchAll(/<a[^>]*aria-current="page"[^>]*>/g)].map((match) => match[0])

        if (!inHeader) {
          expect(marked).toEqual([])
          return
        }

        expect(marked.length).toBeGreaterThan(0)

        for (const tag of marked) {
          expect(tag, tag).toContain(`href="${page.path}"`)
        }
      })

      it("keeps its own content", () => {
        expect(page.html).toContain(page.keeps)
      })

      it("carries the public footer, not a local one", () => {
        // The legal column is the shell's: the registered name and the support
        // address come from lib/site-config.ts, and no other footer prints them.
        expect(page.html).toContain(LEGAL.entityName)
        expect(page.html).toContain(LEGAL.supportEmail)
      })

      it("has the skip link the shell puts first", () => {
        expect(page.html).toContain("Skip to main content")
        expect(page.html.indexOf("Skip to main content")).toBeLessThan(page.html.indexOf("<header"))
      })
    })
  }

  it("no longer imports the old header or footer in those three files", () => {
    const sources = [
      "app/how-it-works/HowItWorksClient.tsx",
      "app/about/page.tsx",
      "app/contact/page.tsx",
    ].map((path) => [path, readFileSync(join(ROOT, path), "utf8")] as const)

    for (const [path, source] of sources) {
      expect(source, path).toContain('from "@/components/public/public-shell"')
      expect(source, path).not.toContain("global-footer")
      expect(source, path).not.toContain("<footer")
      expect(source, path).not.toContain("<header")
      expect(source, path).not.toContain("<nav")
    }
  })
})

describe("the root layout and the client wrapper", () => {
  const layout = readFileSync(join(ROOT, "app", "layout.tsx"), "utf8")
  const wrapper = readFileSync(join(ROOT, "app", "ClientWrapper.tsx"), "utf8")

  it("describes the product in plain words", () => {
    expect(layout).not.toMatch(/premier/i)
    expect(layout).not.toMatch(/competitive/i)
    expect(layout).toContain("metadataBase: new URL(appUrl(\"public\", \"/\"))")
    expect(layout).toContain("url: appUrl(\"public\", \"/\")")
  })

  it("takes the site address from the config, not from a typed domain", () => {
    expect(layout).not.toMatch(/vercel\.app/i)
    expect(layout).not.toMatch(/https:\/\/[a-z0-9.-]*affilova/i)
    expect(layout).toContain('from "@/lib/identity/app-urls"')
  })

  it("sets no alternates in the root layout, which every page would inherit", () => {
    expect(layout).not.toMatch(/alternates\s*:/)
    expect(layout).not.toMatch(/canonical\s*:/)
  })

  it("keeps the loading indicator and drops the dead badge effect", () => {
    expect(wrapper).toContain("GlobalLoadingIndicator")
    expect(wrapper).toContain("Suspense")
    expect(wrapper).not.toContain("removeV0Badge")
    expect(wrapper).not.toContain("console.log")
    expect(wrapper).not.toContain("console.")
    expect(wrapper).not.toContain("useEffect")
  })

  it("has no console call in the wrapper", () => {
    expect(wrapper.match(/console\.\w+/g)).toBeNull()
  })
})

describe("the files that were deleted", () => {
  const REMOVED = [
    "public/affiliate-dashboard-earnings-tracking-professional.jpg",
    "public/affiliate-marketing-.jpg",
    "public/professional-affiliate-marketing-dashboard-with-gr.jpg",
    "public/vendor-dashboard-analytics-green-professional-inte.jpg",
    "public/placeholder.jpg",
    "public/placeholder.svg",
    "public/placeholder-user.jpg",
  ]

  const TEXT = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".md", ".mdx", ".css", ".html", ".txt", ".yml", ".yaml"])
  // The file doing the checking is the one file that has to name what it checks.
  const SELF = "tests/public-shell-swap.test.ts"
  const SKIP = new Set(["node_modules", ".git", ".next", "coverage", "playwright-report", "design-review"])

  function walk(directory: string): string[] {
    const found: string[] = []

    for (const entry of readdirSync(directory)) {
      if (SKIP.has(entry)) {
        continue
      }

      const path = join(directory, entry)

      if (statSync(path).isDirectory()) {
        found.push(...walk(path))
        continue
      }

      const dot = entry.lastIndexOf(".")

      if (dot > 0 && TEXT.has(entry.slice(dot))) {
        found.push(path)
      }
    }

    return found
  }

  it("are gone from the tree", () => {
    for (const path of REMOVED) {
      expect(() => statSync(join(ROOT, path)), path).toThrow()
    }
  })

  it("are referenced nowhere in the repository", () => {
    const files = walk(ROOT)
    const hits: string[] = []

    for (const file of files) {
      if (relative(ROOT, file) === SELF) {
        continue
      }

      const source = readFileSync(file, "utf8")

      for (const path of REMOVED) {
        const name = path.split("/").pop() ?? path

        if (source.includes(path) || source.includes(name)) {
          hits.push(`${relative(ROOT, file)}: ${name}`)
        }
      }
    }

    expect(hits).toEqual([])
  })

  it("keeps the files the platform needs", () => {
    expect(() => statSync(join(ROOT, "public", "googleee408b8fe7ac2d9a.html"))).not.toThrow()
    expect(() => statSync(join(ROOT, "public", "icon-512.png"))).not.toThrow()
    expect(() => statSync(join(ROOT, "public", "icon-192.png"))).not.toThrow()
  })
})
