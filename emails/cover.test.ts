import { describe, expect, it } from "vitest"

import { EMAIL_COVER_PIXELS, emailCoverUrl } from "@/emails/cover"

const CLOUD = "affilova"

describe("emailCoverUrl", () => {
  it("asks for a square JPEG at twice the box, never f_auto", () => {
    const url = emailCoverUrl("products/cover-1", CLOUD)

    expect(url).toBe(
      `https://res.cloudinary.com/${CLOUD}/image/upload/c_fill,w_${EMAIL_COVER_PIXELS},h_${EMAIL_COVER_PIXELS},f_jpg,q_auto/products/cover-1`,
    )
    expect(url).not.toContain("f_auto")
    expect(url).not.toContain("f_webp")
  })

  it("is absolute https, so a client that proxies images still resolves it", () => {
    expect(emailCoverUrl("products/cover-1", CLOUD)?.startsWith("https://")).toBe(true)
  })

  it("returns null rather than a URL that 404s", () => {
    expect(emailCoverUrl(null, CLOUD)).toBeNull()
    expect(emailCoverUrl(undefined, CLOUD)).toBeNull()
    expect(emailCoverUrl("", CLOUD)).toBeNull()
    expect(emailCoverUrl("products/cover-1", "")).toBeNull()
    expect(emailCoverUrl("products/cover-1", null)).toBeNull()
    // A public id that could carry its own transformation or query.
    expect(emailCoverUrl("products/cover-1?x=1", CLOUD)).toBeNull()
    expect(emailCoverUrl("https://evil.example/a.png", CLOUD)).toBeNull()
    expect(emailCoverUrl("products/cover 1", CLOUD)).toBeNull()
  })
})
