import { readdirSync, statSync } from "node:fs"
import { join } from "node:path"

import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// The photography rule, as a test.
//
// Two claims the design system makes, and this file checks both against real
// output rather than against the doc:
//
//  1. every photograph is at most 200 KB, because the first image to load on a
//     phone is the first thing that costs a person money;
//  2. every image in rendered output carries an alt attribute. A decorative one
//     carries alt="" and is skipped by a screen reader; a meaningful one carries
//     words. A missing attribute is the case this catches, because that is where
//     a browser invents alt text from the file name.
//
// The components are rendered here rather than in a browser: an image tag either
// has the attribute or it does not.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  redirect: vi.fn(),
}))

import { OverviewPanel } from "@/components/affiliate/overview-panel"
import { AuthShell } from "@/components/auth/auth-shell"
import type { Overview } from "@/lib/affiliate/read-types"
import { resolveRange, type LagosRange } from "@/lib/dates/lagos"

const PHOTOGRAPHY = join(process.cwd(), "public", "images", "photography")
const LIMIT_BYTES = 200 * 1024

function html(node: ReactElement): string {
  return renderToStaticMarkup(node)
}

/** Every `<img …>` tag in a string of markup. */
function imageTags(markup: string): string[] {
  return [...markup.matchAll(/<img\b[^>]*>/g)].map((match) => match[0])
}

/** The `<img …>` tags that load one of the approved photographs. */
function photoTags(markup: string): string[] {
  return imageTags(markup).filter((image) => image.includes("/images/photography/"))
}

function range(): LagosRange {
  const result = resolveRange({ preset: "last7" }, new Date("2026-11-20T15:23:00.000Z"))

  if (!result.ok) {
    throw new Error("the test range must resolve")
  }

  return result.range
}

const EMPTY_OVERVIEW: Overview = {
  clicks: 0,
  uniqueClicks: 0,
  orders: 0,
  revenueKobo: 0,
  commissionKobo: 0,
  conversionBps: 0,
  epcKoboPer100Clicks: 0,
  balance: { pendingKobo: 0, availableKobo: 0, totalKobo: 0, negative: false },
}

function authPanel(): string {
  return html(
    createElement(AuthShell, {
      panel: { heading: "Sign in to your account", body: "One place for your work." },
      children: createElement("p", null, "The form"),
    }),
  )
}

describe("the photography files", () => {
  it("holds the nine approved photographs and their credits", () => {
    expect(readdirSync(PHOTOGRAPHY).sort()).toEqual([
      "auth-main.jpg",
      "auth-secondary.jpg",
      "creator-desk.jpg",
      "credits.txt",
      "dashboard-promo.jpg",
      "phone-in-hand.jpg",
      "recording-studio.jpg",
      "shop-interior.jpg",
      "tablet-reading.jpg",
      "two-at-laptop.jpg",
    ])
  })

  it("keeps every photograph at or under 200 KB", () => {
    const oversized = readdirSync(PHOTOGRAPHY)
      .filter((file) => file.endsWith(".jpg"))
      .map((file) => ({ file, bytes: statSync(join(PHOTOGRAPHY, file)).size }))
      .filter((entry) => entry.bytes > LIMIT_BYTES)

    expect(oversized).toEqual([])
  })
})

describe("every rendered image", () => {
  it("carries an alt attribute in the auth panel", () => {
    const markup = authPanel()
    const images = imageTags(markup)

    // The wordmark is an image too, and it is the one that carries a name.
    expect(images.length).toBeGreaterThan(2)

    for (const image of images) {
      expect(image).toContain("alt=")
    }

    expect(photoTags(markup)).toHaveLength(2)
  })

  it("carries an alt attribute in the empty overview", () => {
    const markup = html(
      createElement(OverviewPanel, {
        range: range(),
        today: "2026-11-20",
        overview: EMPTY_OVERVIEW,
        series: [],
      }),
    )

    const images = photoTags(markup)

    expect(images).toHaveLength(1)
    expect(images[0]).toContain('alt=""')
  })

  it("loads lazily and states a size, so the box is reserved before the file arrives", () => {
    for (const image of photoTags(authPanel())) {
      expect(image).toContain('loading="lazy"')
      expect(image).toMatch(/width="\d+"/)
      expect(image).toMatch(/height="\d+"/)
    }
  })

  it("never sets the two auth photographs as a background", () => {
    const markup = authPanel()

    expect(markup).not.toContain("background-image")
    expect(markup).not.toContain("url(")
  })
})
