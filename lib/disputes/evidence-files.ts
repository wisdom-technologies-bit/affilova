/**
 * The rules for a file attached to a dispute.
 *
 * These mirror the database exactly (public.add_dispute_evidence and the
 * dispute_evidence_limits() function): ten items, 25 MB in all, 10 MB a file,
 * and five types. The database is the authority; this module exists so the
 * screen can refuse a file with a sentence before a byte is uploaded, and so the
 * two lists cannot drift without a test failing.
 *
 * Money never passes through here. A file is an attachment for a person to read
 * and to re-upload by hand on the Paystack dashboard.
 */

/** Ten megabytes, matching MAX_FILE_BYTES in the SQL. */
export const EVIDENCE_MAX_FILE_BYTES = 10 * 1024 * 1024

/** Ten items a dispute, matching the SQL. */
export const EVIDENCE_MAX_ITEMS = 10

/** Twenty-five megabytes a dispute, matching the SQL. */
export const EVIDENCE_MAX_TOTAL_BYTES = 25 * 1024 * 1024

/**
 * Extension to content type. The database accepts exactly these five types, so
 * a sixth entry here would be refused there: the test keeps them in step.
 */
export const EVIDENCE_ALLOWED_TYPES: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  txt: "text/plain",
}

/** What the file picker offers, and what the drop zone says it takes. */
export const EVIDENCE_ACCEPT =
  ".pdf,.png,.jpg,.webp,.txt,application/pdf,image/png,image/jpeg,image/webp,text/plain"

/** The sentence under the drop zone. One line, sentence case. */
export const EVIDENCE_RULES_TEXT =
  "PDF, PNG, JPG, WEBP or TXT. Up to 10 MB each, 10 items and 25 MB a dispute."

export type EvidenceFileRejection =
  | "invalid_filename"
  | "empty_file"
  | "too_large"
  | "not_allowed_type"
  | "double_extension"
  | "too_many_items"
  | "total_too_large"

export type EvidenceFileValidation =
  | {
      ok: true
      sanitizedName: string
      extension: string
      contentType: string
    }
  | {
      ok: false
      code: EvidenceFileRejection
      message: string
    }

/**
 * The message a person reads. Sentence case, says what to do next, and never
 * mentions a code.
 */
export function evidenceRejectionMessage(code: EvidenceFileRejection): string {
  switch (code) {
    case "invalid_filename":
      return "That file name cannot be used. Rename the file and try again."
    case "empty_file":
      return "That file is empty."
    case "too_large":
      return "Each file must be 10 MB or smaller."
    case "not_allowed_type":
      return "Only PDF, PNG, JPG, WEBP and TXT files can be attached."
    case "double_extension":
      return "That name hides a second extension. Rename the file and try again."
    case "too_many_items":
      return "A dispute holds ten items. Remove one before adding another."
    case "total_too_large":
      return "A dispute holds 25 MB of files. Remove one before adding another."
    default:
      return "That file cannot be attached."
  }
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".")

  if (dot <= 0 || dot === name.length - 1) {
    return ""
  }

  return name.slice(dot + 1).toLowerCase()
}

const EXECUTABLE_INNER = new Set([
  "exe", "bat", "cmd", "com", "scr", "msi", "js", "mjs", "cjs", "vbs", "vbe",
  "ps1", "psm1", "jar", "sh", "app", "dll", "hta", "wsf", "svg", "html", "htm",
  "php", "py", "rb", "pl",
])

/** `receipt.pdf.exe` is not a PDF, whatever the last dot says. */
function hasDangerousInnerExtension(name: string): boolean {
  const parts = name.toLowerCase().split(".")

  if (parts.length < 3) {
    return false
  }

  return parts.slice(1, -1).some((part) => EXECUTABLE_INNER.has(part))
}

/**
 * The name kept on the row and used in the storage key: no path separators, no
 * control characters, and no more than 120 characters including the extension.
 */
export function sanitizeEvidenceName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ""
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[^\w.\- ()]/g, "_")
    .trim()

  if (cleaned.length <= 120) {
    return cleaned
  }

  const dot = cleaned.lastIndexOf(".")
  const extension = dot > 0 ? cleaned.slice(dot) : ""
  const room = Math.max(120 - extension.length, 1)

  return `${cleaned.slice(0, room)}${extension}`.slice(0, 120)
}

/**
 * Check one file against every rule the database enforces, plus the two the
 * screen knows about (how many items the dispute already holds and how many
 * bytes). The size is what the browser reports; the real size is checked again
 * against the stored object before the item is confirmed.
 */
export function validateEvidenceFile(input: {
  filename: string
  sizeBytes: number
  itemsSoFar: number
  bytesSoFar: number
}): EvidenceFileValidation {
  const sanitizedName = sanitizeEvidenceName(input.filename)

  if (sanitizedName === "" || sanitizedName === "." || sanitizedName.includes("..")) {
    return { ok: false, code: "invalid_filename", message: evidenceRejectionMessage("invalid_filename") }
  }

  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return { ok: false, code: "empty_file", message: evidenceRejectionMessage("empty_file") }
  }

  if (input.sizeBytes > EVIDENCE_MAX_FILE_BYTES) {
    return { ok: false, code: "too_large", message: evidenceRejectionMessage("too_large") }
  }

  const extension = extensionOf(sanitizedName)
  const contentType = EVIDENCE_ALLOWED_TYPES[extension]

  if (extension === "" || contentType === undefined) {
    return {
      ok: false,
      code: "not_allowed_type",
      message: evidenceRejectionMessage("not_allowed_type"),
    }
  }

  if (hasDangerousInnerExtension(sanitizedName)) {
    return {
      ok: false,
      code: "double_extension",
      message: evidenceRejectionMessage("double_extension"),
    }
  }

  if (input.itemsSoFar >= EVIDENCE_MAX_ITEMS) {
    return {
      ok: false,
      code: "too_many_items",
      message: evidenceRejectionMessage("too_many_items"),
    }
  }

  if (input.bytesSoFar + input.sizeBytes > EVIDENCE_MAX_TOTAL_BYTES) {
    return {
      ok: false,
      code: "total_too_large",
      message: evidenceRejectionMessage("total_too_large"),
    }
  }

  return { ok: true, sanitizedName, extension, contentType }
}

/** The prefix every object for one dispute sits under. */
export function evidenceKeyPrefix(disputeId: string): string {
  return `disputes/${disputeId}/`
}

/**
 * Where the object lives: disputes/<dispute>/<evidence>/<name>.
 *
 * The dispute prefix is what makes "one dispute's files" a thing an operator can
 * reason about, and the evidence id keeps two files with the same name apart.
 */
export function buildEvidenceStorageKey(
  disputeId: string,
  evidenceId: string,
  sanitizedName: string,
): string {
  return `${evidenceKeyPrefix(disputeId)}${evidenceId}/${sanitizedName}`
}

/** Bytes as a person reads them: 1.2 MB, 480 KB, 12 bytes. */
export function formatFileSize(bytes: bigint | number | null): string {
  if (bytes === null) {
    return "Unknown size"
  }

  const value = typeof bytes === "bigint" ? Number(bytes) : bytes

  if (!Number.isFinite(value) || value < 0) {
    return "Unknown size"
  }

  if (value < 1024) {
    return `${value} bytes`
  }

  const kilobytes = value / 1024

  if (kilobytes < 1024) {
    return `${kilobytes < 10 ? kilobytes.toFixed(1) : Math.round(kilobytes)} KB`
  }

  const megabytes = kilobytes / 1024

  return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`
}
