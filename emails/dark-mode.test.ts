import { describe, expect, it } from "vitest"

import { emailTemplateCatalog } from "@/emails/catalog"
import { hasDarkMode, unwrapDarkModeCss } from "@/emails/dark-mode"
import { EMAIL_DARK_COLOURS } from "@/lib/design/tokens"

// The unwrapper the style guide and the screenshots depend on.
//
// If it silently did nothing, the dark frames and the dark screenshots would be
// light ones with a dark label on them, and nobody would notice from the picture.

const SAMPLE = [
  "<html><head><style>",
  ":root { color-scheme: light dark; }",
  "@media (prefers-color-scheme: dark) {",
  "  .em-page { background-color: #12140F !important; }",
  "  .em-card { background-color: #1B1E19 !important; }",
  "}",
  "@media (max-width: 480px) { .em-container { width: 100% !important; } }",
  "</style></head><body class=\"em-page\"></body></html>",
].join("\n")

describe("unwrapDarkModeCss", () => {
  it("lifts the dark declarations out and keeps the phone rules wrapped", () => {
    const unwrapped = unwrapDarkModeCss(SAMPLE)

    expect(unwrapped).not.toContain("@media (prefers-color-scheme: dark)")
    expect(unwrapped).toContain(".em-page { background-color: #12140F !important; }")
    expect(unwrapped).toContain("@media (max-width: 480px)")
  })

  it("leaves a message with no dark block alone", () => {
    const plain = "<html><head><style>.a{color:red}</style></head><body></body></html>"

    expect(unwrapDarkModeCss(plain)).toBe(plain)
    expect(hasDarkMode(plain)).toBe(false)
  })

  it("lifts the real dark palette out of every template", () => {
    for (const entry of emailTemplateCatalog()) {
      const unwrapped = unwrapDarkModeCss(entry.html)

      expect(hasDarkMode(entry.html), `${entry.name} has no dark block`).toBe(true)
      expect(unwrapped, `${entry.name} still has the media query`).not.toContain(
        "@media (prefers-color-scheme: dark)",
      )
      expect(unwrapped, `${entry.name} lost its dark page colour`).toContain(EMAIL_DARK_COLOURS.page)
      expect(unwrapped).toContain(EMAIL_DARK_COLOURS.card)
    }
  })
})
