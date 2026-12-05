/**
 * What a file's bytes say they are.
 *
 * The extension and the browser's `File.type` are both claims. This reads the
 * first few kilobytes of an uploaded object and answers with the type the bytes
 * actually are, so a PDF renamed to `.png` is caught before it becomes an item
 * on a dispute. The scanner repeats the check with libmagic; this one exists so
 * a file is refused at the door rather than twenty minutes later.
 *
 * No dependency: five signatures and a UTF-8 check is all the allow-list needs.
 */

export type SniffedContentType =
  | "application/pdf"
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "text/plain"

/** How many bytes are enough to identify every type on the allow-list. */
export const SNIFF_BYTES = 4096

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) {
    return false
  }

  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) {
      return false
    }
  }

  return true
}

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  const signature: number[] = []

  for (let index = 0; index < text.length; index += 1) {
    signature.push(text.charCodeAt(index))
  }

  return startsWith(bytes, signature, offset)
}

/**
 * Known binaries whose first bytes happen to be printable. A four-byte ELF
 * magic is all ASCII, and a text check alone would call it a text file.
 */
const BINARY_MAGICS: readonly (readonly number[])[] = [
  [0x7f, 0x45, 0x4c, 0x46], // \x7fELF
  [0x50, 0x4b, 0x03, 0x04], // a zip, and every office document
  [0x1f, 0x8b], // gzip
  [0x4d, 0x5a], // a Windows executable
  [0x47, 0x49, 0x46, 0x38], // GIF8
  [0x25, 0x21, 0x50, 0x53], // %!PS
  [0x42, 0x4d], // BM, a bitmap
  [0xca, 0xfe, 0xba, 0xbe], // a Mach-O universal binary
]

function isKnownBinary(bytes: Uint8Array): boolean {
  return BINARY_MAGICS.some((magic) => startsWith(bytes, magic))
}

/**
 * True when the bytes are text a person could read: valid UTF-8, no NUL, and no
 * control character other than a tab, a line break or a form feed.
 */
function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) {
    return false
  }

  for (const byte of bytes) {
    if (byte === 0) {
      return false
    }

    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x0c) {
      return false
    }
  }

  try {
    // A truncated multi-byte character at the end of the range is expected: the
    // range cuts the file, not the file itself. Only the bytes present are
    // decoded, and `fatal` still rejects a sequence that cannot be UTF-8.
    new TextDecoder("utf-8", { fatal: true }).decode(bytes)

    return true
  } catch {
    return false
  }
}

/**
 * The content type the bytes themselves declare, or null when they declare
 * nothing this app accepts.
 */
export function sniffContentType(head: Uint8Array): SniffedContentType | null {
  if (head.length === 0) {
    return null
  }

  // %PDF-
  if (asciiAt(head, 0, "%PDF-")) {
    return "application/pdf"
  }

  // 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png"
  }

  // FF D8 FF
  if (startsWith(head, [0xff, 0xd8, 0xff])) {
    return "image/jpeg"
  }

  // RIFF....WEBP
  if (asciiAt(head, 0, "RIFF") && asciiAt(head, 8, "WEBP")) {
    return "image/webp"
  }

  if (isKnownBinary(head)) {
    return null
  }

  // A UTF-8 byte order mark is still text.
  if (startsWith(head, [0xef, 0xbb, 0xbf]) && looksLikeText(head.subarray(3))) {
    return "text/plain"
  }

  if (looksLikeText(head)) {
    return "text/plain"
  }

  return null
}

/**
 * Whether a file's bytes are the type the person's file name claimed.
 *
 * `image/jpeg` covers both `.jpg` and `.jpeg`, and a text file may arrive with
 * a BOM, so this compares the sniffed type rather than the exact bytes.
 */
export function contentMatchesDeclaredType(
  head: Uint8Array,
  declaredType: string,
): boolean {
  const sniffed = sniffContentType(head)

  if (sniffed === null) {
    return false
  }

  return sniffed === declaredType.trim().toLowerCase()
}
