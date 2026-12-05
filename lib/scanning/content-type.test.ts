import { describe, expect, it } from "vitest"

import { contentMatchesDeclaredType, sniffContentType, SNIFF_BYTES } from "./content-type"

// What the bytes say, against what the name claimed.
//
// A file's extension is a claim and the browser's `File.type` is a second
// claim. Neither is evidence, so the server reads the first few kilobytes and
// compares. These tests are the allow-list, byte for byte.

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values)
}

function text(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

const PDF = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37) // %PDF-1.7
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00)
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10)
const WEBP = new Uint8Array(16)

WEBP.set(text("RIFF"), 0)
WEBP.set(text("WEBP"), 8)

describe("sniffContentType", () => {
  it("reads a PDF", () => {
    expect(sniffContentType(PDF)).toBe("application/pdf")
  })

  it("reads a PNG", () => {
    expect(sniffContentType(PNG)).toBe("image/png")
  })

  it("reads a JPEG", () => {
    expect(sniffContentType(JPEG)).toBe("image/jpeg")
  })

  it("reads a WEBP, which is a RIFF container with WEBP at byte eight", () => {
    expect(sniffContentType(WEBP)).toBe("image/webp")
  })

  it("reads plain text", () => {
    expect(sniffContentType(text("The buyer downloaded the file three times.\n"))).toBe("text/plain")
  })

  it("reads text with a UTF-8 byte order mark", () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...text("receipt")])

    expect(sniffContentType(withBom)).toBe("text/plain")
  })

  it("reads text that is not English", () => {
    expect(sniffContentType(text("Naira 12,000 was paid on 3 March."))).toBe("text/plain")
  })

  it("says nothing about a binary file that is not on the list", () => {
    expect(sniffContentType(bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00))).toBeNull() // a zip
    expect(sniffContentType(bytes(0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00))).toBeNull() // ELF
    expect(sniffContentType(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBeNull() // GIF89a
    expect(sniffContentType(bytes(0x1f, 0x8b, 0x08, 0x00))).toBeNull() // gzip
  })

  it("says nothing about an empty file", () => {
    expect(sniffContentType(new Uint8Array())).toBeNull()
  })

  it("refuses bytes with a control character, which no text file has", () => {
    expect(sniffContentType(bytes(0x68, 0x69, 0x00, 0x00, 0x68))).toBeNull()
  })

  it("refuses a byte sequence that is not UTF-8", () => {
    expect(sniffContentType(bytes(0x68, 0x69, 0xff, 0xfe, 0x68))).toBeNull()
  })

  it("needs no more than the range the server reads", () => {
    expect(SNIFF_BYTES).toBeGreaterThanOrEqual(8)
    expect(SNIFF_BYTES).toBeLessThanOrEqual(8192)
  })
})

describe("contentMatchesDeclaredType", () => {
  it("accepts bytes that are the declared type", () => {
    expect(contentMatchesDeclaredType(PDF, "application/pdf")).toBe(true)
    expect(contentMatchesDeclaredType(PNG, "image/png")).toBe(true)
    expect(contentMatchesDeclaredType(JPEG, "image/jpeg")).toBe(true)
    expect(contentMatchesDeclaredType(WEBP, "image/webp")).toBe(true)
    expect(contentMatchesDeclaredType(text("hello"), "text/plain")).toBe(true)
  })

  it("refuses a PDF renamed to .png", () => {
    expect(contentMatchesDeclaredType(PDF, "image/png")).toBe(false)
  })

  it("refuses an executable renamed to .pdf", () => {
    expect(contentMatchesDeclaredType(bytes(0x7f, 0x45, 0x4c, 0x46, 0x02), "application/pdf")).toBe(false)
  })

  it("refuses a text file renamed to .pdf", () => {
    expect(contentMatchesDeclaredType(text("not really a pdf"), "application/pdf")).toBe(false)
  })

  it("ignores the case and the spacing of the declared type", () => {
    expect(contentMatchesDeclaredType(PDF, " Application/PDF ")).toBe(true)
  })
})
