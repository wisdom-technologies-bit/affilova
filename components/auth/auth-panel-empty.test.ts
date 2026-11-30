import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// The auth panel with no photographs to show.
//
// The list of approved photographs is data, and data can be empty: a fork that
// has not added the files, a review environment, a deploy where the folder was
// left out. The panel must then draw the facts alone and reserve no space for a
// photograph, so the layout is the same shape it was before photography existed
// and nothing is waiting for a file that will never arrive.
//
// This is a separate file because the mock is per module graph: here the list is
// empty, and in auth-pages.test.ts it is the real one.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}))

vi.mock("@/lib/identity/auth-preview", () => ({
  AUTH_PHOTOS: [],
}))

import { AuthShell } from "./auth-shell"

function html(node: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(node)
}

describe("the auth panel without photographs", () => {
  const markup = html(
    createElement(AuthShell, {
      panel: { heading: "Sign in to your account", body: "One place for your work." },
      children: createElement("p", null, "The form"),
    }),
  )

  it("renders no photograph and requests none", () => {
    // The wordmark is still an image; a photograph is not.
    expect(markup).not.toContain("/images/photography/")
    for (const image of [...markup.matchAll(/<img\b[^>]*>/g)].map((match) => match[0])) {
      expect(image).toContain("/brand/")
    }
  })

  it("reserves no space for one", () => {
    // The composition is a flex row with its own top margin. Neither is in the
    // markup when the list is empty, so the facts sit directly under the body.
    expect(markup).not.toContain("[@media(min-height:760px)]:flex")
    expect(markup).not.toContain("rounded-t-full")
  })

  it("keeps everything else the panel promises", () => {
    expect(markup).toContain("Sign in to your account")
    expect(markup).toContain("One place for your work.")
    expect(markup).toContain("Files are security scanned")
    expect(markup).toContain("Paystack")
    expect(markup).toContain('href="/terms-of-service"')
    expect(markup).toContain('href="/privacy-policy"')
  })
})
