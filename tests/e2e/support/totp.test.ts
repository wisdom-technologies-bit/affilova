import { describe, expect, it } from "vitest"

import { base32Decode, totp } from "./totp"

// The RFC's own vectors, so the code the suite types into a real enrolment form
// is proven correct here rather than discovered in CI.
//
// RFC 6238 appendix B, SHA-1 rows. The seed is the ASCII string
// "12345678901234567890", which is base32 "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ".

const SEED = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"

const VECTORS: { seconds: number; code: string }[] = [
  { seconds: 59, code: "94287082" },
  { seconds: 1_111_111_109, code: "07081804" },
  { seconds: 1_111_111_111, code: "14050471" },
  { seconds: 1_234_567_890, code: "89005924" },
  { seconds: 2_000_000_000, code: "69279037" },
  { seconds: 20_000_000_000, code: "65353130" },
]

describe("base32Decode", () => {
  it("decodes the RFC seed to its ASCII bytes", () => {
    expect(base32Decode(SEED).toString("ascii")).toBe("12345678901234567890")
  })

  it("ignores the spaces the setup key is displayed with", () => {
    expect(base32Decode("GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ").toString("ascii")).toBe(
      "12345678901234567890",
    )
  })

  it("refuses a key that is not base32", () => {
    expect(() => base32Decode("not-a-base32-key!")).toThrow(/not base32/)
  })
})

describe("totp", () => {
  for (const vector of VECTORS) {
    it(`matches RFC 6238 at ${vector.seconds} seconds`, () => {
      expect(totp(SEED, { at: vector.seconds, digits: 8 })).toBe(vector.code)
    })
  }

  it("gives six digits, zero padded, by default", () => {
    expect(totp(SEED, { at: 59 })).toBe("287082")
    expect(totp(SEED, { at: 1_234_567_890 })).toBe("005924")
  })

  it("changes once per thirty second step", () => {
    // 990 to 1019 is one step; 1020 starts the next.
    const first = totp(SEED, { at: 990 })
    const sameStep = totp(SEED, { at: 1_019 })
    const nextStep = totp(SEED, { at: 1_020 })

    expect(sameStep).toBe(first)
    expect(nextStep).not.toBe(first)
  })
})
