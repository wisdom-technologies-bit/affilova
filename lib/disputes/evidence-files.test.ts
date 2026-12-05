import { describe, expect, it } from "vitest"

import {
  buildEvidenceStorageKey,
  EVIDENCE_ALLOWED_TYPES,
  EVIDENCE_MAX_FILE_BYTES,
  EVIDENCE_MAX_ITEMS,
  EVIDENCE_MAX_TOTAL_BYTES,
  evidenceKeyPrefix,
  evidenceRejectionMessage,
  formatFileSize,
  sanitizeEvidenceName,
  validateEvidenceFile,
} from "./evidence-files"

// The rules a file has to pass, and the words a person is refused with.
//
// The numbers here are the database's numbers (public.dispute_evidence_limits
// and the checks inside add_dispute_evidence). A change on one side without the
// other fails this file or the Postgres harness, which is the point.

const CLEAN = { itemsSoFar: 0, bytesSoFar: 0 }

describe("the limits", () => {
  it("are the database's limits", () => {
    expect(EVIDENCE_MAX_FILE_BYTES).toBe(10 * 1024 * 1024)
    expect(EVIDENCE_MAX_TOTAL_BYTES).toBe(25 * 1024 * 1024)
    expect(EVIDENCE_MAX_ITEMS).toBe(10)
  })

  it("allow exactly the five types the SQL accepts", () => {
    expect(Object.keys(EVIDENCE_ALLOWED_TYPES).sort()).toEqual(["jpg", "pdf", "png", "txt", "webp"])
    expect(Object.values(EVIDENCE_ALLOWED_TYPES).sort()).toEqual([
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/webp",
      "text/plain",
    ])
  })
})

describe("validateEvidenceFile", () => {
  it("accepts each allowed type and returns the type it maps to", () => {
    for (const [extension, contentType] of Object.entries(EVIDENCE_ALLOWED_TYPES)) {
      const result = validateEvidenceFile({ ...CLEAN, filename: `receipt.${extension}`, sizeBytes: 2048 })

      expect(result).toEqual({
        ok: true,
        sanitizedName: `receipt.${extension}`,
        extension,
        contentType,
      })
    }
  })

  it("refuses a type outside the five, in one sentence", () => {
    const result = validateEvidenceFile({ ...CLEAN, filename: "evidence.zip", sizeBytes: 2048 })

    expect(result.ok).toBe(false)
    expect(result.ok ? "" : result.message).toBe(
      "Only PDF, PNG, JPG, WEBP and TXT files can be attached.",
    )
  })

  it("refuses a name with no extension", () => {
    const result = validateEvidenceFile({ ...CLEAN, filename: "receipt", sizeBytes: 10 })

    expect(result.ok).toBe(false)
    expect(result.ok ? "" : result.code).toBe("not_allowed_type")
  })

  it("refuses a file over ten megabytes and says the cap", () => {
    const result = validateEvidenceFile({
      ...CLEAN,
      filename: "scan.pdf",
      sizeBytes: EVIDENCE_MAX_FILE_BYTES + 1,
    })

    expect(result.ok).toBe(false)
    expect(result.ok ? "" : result.message).toBe("Each file must be 10 MB or smaller.")
  })

  it("accepts a file exactly at ten megabytes", () => {
    expect(
      validateEvidenceFile({ ...CLEAN, filename: "scan.pdf", sizeBytes: EVIDENCE_MAX_FILE_BYTES }).ok,
    ).toBe(true)
  })

  it("refuses an empty file", () => {
    const result = validateEvidenceFile({ ...CLEAN, filename: "scan.pdf", sizeBytes: 0 })

    expect(result.ok ? "" : result.code).toBe("empty_file")
  })

  it("refuses a tenth-item overflow with the count in the words", () => {
    const result = validateEvidenceFile({
      filename: "scan.pdf",
      sizeBytes: 100,
      itemsSoFar: EVIDENCE_MAX_ITEMS,
      bytesSoFar: 0,
    })

    expect(result.ok).toBe(false)
    expect(result.ok ? "" : result.message).toBe(
      "A dispute holds ten items. Remove one before adding another.",
    )
  })

  it("refuses the byte that crosses twenty-five megabytes", () => {
    const result = validateEvidenceFile({
      filename: "scan.pdf",
      sizeBytes: 1024,
      itemsSoFar: 3,
      bytesSoFar: EVIDENCE_MAX_TOTAL_BYTES - 1000,
    })

    expect(result.ok).toBe(false)
    expect(result.ok ? "" : result.message).toBe(
      "A dispute holds 25 MB of files. Remove one before adding another.",
    )
  })

  it("accepts the file that lands exactly on the total", () => {
    expect(
      validateEvidenceFile({
        filename: "scan.pdf",
        sizeBytes: 1000,
        itemsSoFar: 3,
        bytesSoFar: EVIDENCE_MAX_TOTAL_BYTES - 1000,
      }).ok,
    ).toBe(true)
  })

  it("refuses a name that hides a second extension", () => {
    const result = validateEvidenceFile({ ...CLEAN, filename: "receipt.exe.pdf", sizeBytes: 10 })

    expect(result.ok ? "" : result.code).toBe("double_extension")
  })

  it("refuses an executable however it is named", () => {
    const result = validateEvidenceFile({ ...CLEAN, filename: "receipt.pdf.exe", sizeBytes: 10 })

    expect(result.ok ? "" : result.code).toBe("not_allowed_type")
  })

  it("refuses a name that is only a path", () => {
    const result = validateEvidenceFile({ ...CLEAN, filename: "../", sizeBytes: 10 })

    expect(result.ok ? "" : result.code).toBe("invalid_filename")
  })

  it("gives every rejection a sentence, never a code", () => {
    for (const code of [
      "invalid_filename",
      "empty_file",
      "too_large",
      "not_allowed_type",
      "double_extension",
      "too_many_items",
      "total_too_large",
    ] as const) {
      const message = evidenceRejectionMessage(code)

      expect(message.length).toBeGreaterThan(10)
      expect(message).toMatch(/\.$/)
      expect(message).not.toMatch(/_/)
    }
  })
})

describe("sanitizeEvidenceName", () => {
  it("drops a directory and keeps the file name", () => {
    expect(sanitizeEvidenceName("C:\\Users\\ada\\receipt.pdf")).toBe("receipt.pdf")
    expect(sanitizeEvidenceName("/tmp/photo one.png")).toBe("photo one.png")
  })

  it("replaces a character that would break a key", () => {
    expect(sanitizeEvidenceName("statement#1.pdf")).toBe("statement_1.pdf")
  })

  it("keeps the extension when it shortens a long name", () => {
    const long = `${"a".repeat(200)}.pdf`
    const shortened = sanitizeEvidenceName(long)

    expect(shortened.length).toBeLessThanOrEqual(120)
    expect(shortened.endsWith(".pdf")).toBe(true)
  })
})

describe("the storage key", () => {
  const dispute = "11111111-1111-4111-8111-111111111111"
  const evidence = "22222222-2222-4222-8222-222222222222"

  it("sits under one prefix per dispute", () => {
    const key = buildEvidenceStorageKey(dispute, evidence, "receipt.pdf")

    expect(key).toBe(`disputes/${dispute}/${evidence}/receipt.pdf`)
    expect(key.startsWith(evidenceKeyPrefix(dispute))).toBe(true)
  })

  it("keeps two files with the same name apart", () => {
    const first = buildEvidenceStorageKey(dispute, evidence, "receipt.pdf")
    const second = buildEvidenceStorageKey(dispute, "33333333-3333-4333-8333-333333333333", "receipt.pdf")

    expect(first).not.toBe(second)
  })
})

describe("formatFileSize", () => {
  it("reads as a person reads it", () => {
    expect(formatFileSize(12)).toBe("12 bytes")
    expect(formatFileSize(2048)).toBe("2.0 KB")
    expect(formatFileSize(1024 * 40)).toBe("40 KB")
    expect(formatFileSize(BigInt(3 * 1024 * 1024))).toBe("3.0 MB")
    expect(formatFileSize(15 * 1024 * 1024)).toBe("15 MB")
  })

  it("says so when there is no size", () => {
    expect(formatFileSize(null)).toBe("Unknown size")
  })
})
