import { createHmac } from "node:crypto"

// TOTP (RFC 6238) with the parameters Supabase uses for an authenticator app:
// SHA-1, six digits, a thirty second step.
//
// It exists because the end-to-end suite enrols a real second factor for the
// staff users it creates, and an authenticator app is not available in CI. About
// forty lines of node:crypto is cheaper than a dependency, and the unit test
// beside this file pins it to the RFC's own vectors, so the arithmetic is proven
// even where the browser flow cannot run.
//
// This is test support only. Nothing in the application imports it.

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

/** RFC 4648 base32, the encoding every authenticator app accepts. */
export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]/g, "")
  const bytes: number[] = []
  let buffer = 0
  let bits = 0

  for (const character of cleaned) {
    const value = BASE32_ALPHABET.indexOf(character)

    if (value === -1) {
      throw new Error("the setup key is not base32")
    }

    buffer = (buffer << 5) | value
    bits += 5

    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }

  return Buffer.from(bytes)
}

export interface TotpOptions {
  /** Seconds since the Unix epoch. Defaults to now. */
  at?: number
  /** The step in seconds. Defaults to 30, which is what Supabase uses. */
  period?: number
  /** Code length. Defaults to 6. */
  digits?: number
}

/**
 * The code for a setup key at a moment in time.
 *
 * The key is the secret an authenticator app is given, with or without the spaces
 * the enrolment page uses for reading it aloud.
 */
export function totp(secret: string, options: TotpOptions = {}): string {
  const period = options.period ?? 30
  const digits = options.digits ?? 6
  const seconds = options.at ?? Math.floor(Date.now() / 1000)
  const counter = Math.floor(seconds / period)

  const message = Buffer.alloc(8)

  message.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  message.writeUInt32BE(counter % 2 ** 32, 4)

  const digest = createHmac("sha1", base32Decode(secret)).update(message).digest()
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f
  const binary =
    ((digest[offset] ?? 0) & 0x7f) * 2 ** 24 +
    ((digest[offset + 1] ?? 0) & 0xff) * 2 ** 16 +
    ((digest[offset + 2] ?? 0) & 0xff) * 2 ** 8 +
    ((digest[offset + 3] ?? 0) & 0xff)

  return String(binary % 10 ** digits).padStart(digits, "0")
}

/**
 * The code an authenticator app would show right now, for a setup key.
 *
 * A code is valid for one step and the server accepts the neighbouring step too,
 * so a run that straddles a boundary still verifies.
 */
export function currentTotp(secret: string): string {
  return totp(secret, { at: Math.floor(Date.now() / 1000) })
}
