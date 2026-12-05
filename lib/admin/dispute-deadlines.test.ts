import { describe, expect, it, vi } from "vitest"

import { deadlineClaimKind, recipientHash, runDisputeDeadlines, type DisputeDeadlineDeps } from "./dispute-deadlines"

// The hourly deadline job: which disputes it writes about, and the fact that the
// claim, not the loop, is what makes an email happen once.

const NOW = new Date("2026-12-04T12:00:00.000Z")

function target(overrides: Partial<Parameters<typeof one>[0]> = {}) {
  return {
    disputeId: "11111111-1111-4111-8111-111111111111",
    orderId: "22222222-2222-4222-8222-222222222222",
    orderNumber: "AFV-2026-0042",
    amountKobo: BigInt(1_250_000),
    currency: "NGN",
    openedAt: "2026-11-20T08:30:00.000Z",
    // 46 hours: inside the 48 hour window, so this dispute is due soon.
    dueAt: new Date(NOW.getTime() + 46 * 60 * 60 * 1000).toISOString(),
    evidenceStatus: "none",
    ...overrides,
  }
}

function one(overrides: Record<string, unknown>) {
  return target(overrides as never)
}

function deps(overrides: Partial<DisputeDeadlineDeps> = {}): DisputeDeadlineDeps {
  return {
    targets: async () => [target()],
    recipients: async () => [{ userId: "u1", email: "finance@example.com" }],
    claim: async () => true,
    settle: async () => undefined,
    send: async () => ({ ok: true, messageId: "m1" }),
    branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
    disputeUrl: (id) => `https://admin.affilova.example/transactions/disputes/${id}`,
    now: NOW,
    ...overrides,
  }
}

describe("runDisputeDeadlines", () => {
  it("sends one email for a dispute due inside 48 hours", async () => {
    const sent: { to: string; subject: string }[] = []
    const summary = await runDisputeDeadlines(
      deps({
        send: async (input) => {
          sent.push({ to: input.to, subject: input.subject })
          return { ok: true, messageId: "m1" }
        },
      }),
    )

    expect(summary).toEqual({ considered: 1, sent: 1, skipped: 0, failed: 0 })
    expect(sent[0]?.subject).toContain("AFV-2026-0042")
    expect(sent[0]?.subject).toContain("due soon")
  })

  it("skips a dispute with no deadline, because there is nothing to warn about", async () => {
    const send = vi.fn()

    const summary = await runDisputeDeadlines(deps({ targets: async () => [target({ dueAt: null })], send }))

    expect(summary).toEqual({ considered: 0, sent: 0, skipped: 0, failed: 0 })
    expect(send).not.toHaveBeenCalled()
  })

  it("writes about an overdue dispute, and says so", async () => {
    const subjects: string[] = []

    await runDisputeDeadlines(
      deps({
        targets: async () => [target({ dueAt: new Date(NOW.getTime() - 86_400_000).toISOString() })],
        send: async (input) => {
          subjects.push(input.subject)
          return { ok: true, messageId: "m1" }
        },
      }),
    )

    expect(subjects[0]).toContain("overdue")
  })

  it("sends once when the claim is already taken, which is what a second run in the hour sees", async () => {
    const send = vi.fn(async () => ({ ok: true, messageId: "m1" }))

    const summary = await runDisputeDeadlines(deps({ claim: async () => false, send }))

    expect(summary).toEqual({ considered: 1, sent: 0, skipped: 1, failed: 0 })
    expect(send).not.toHaveBeenCalled()
  })

  it("uses a key that names the dispute and the state, so each state sends once", async () => {
    const keys: string[] = []

    await runDisputeDeadlines(
      deps({
        claim: async (kind) => {
          keys.push(kind)
          return true
        },
      }),
    )

    expect(keys).toEqual(["dispute_deadline:11111111-1111-4111-8111-111111111111:due_soon"])
    expect(deadlineClaimKind("d", "overdue")).toBe("dispute_deadline:d:overdue")
  })

  it("releases the claim when the send fails, so the next hour tries again", async () => {
    const settled: unknown[] = []

    const summary = await runDisputeDeadlines(
      deps({
        send: async () => ({ ok: false }),
        settle: async (_kind, _hash, result) => {
          settled.push(result)
        },
      }),
    )

    expect(summary.failed).toBe(1)
    expect(settled).toEqual([{ ok: false }])
  })

  it("counts a claim failure without stopping the other recipients", async () => {
    const summary = await runDisputeDeadlines(
      deps({
        recipients: async () => [
          { userId: "u1", email: "a@example.com" },
          { userId: "u2", email: "b@example.com" },
        ],
        claim: async (_kind, _order, hash) => {
          if (hash === recipientHash("a@example.com")) {
            throw new Error("db_down")
          }

          return true
        },
      }),
    )

    expect(summary).toEqual({ considered: 1, sent: 1, skipped: 0, failed: 1 })
  })

  it("hashes the recipient, so no address is stored in the claim", () => {
    const hash = recipientHash(" Finance@Example.com ")

    expect(hash).toHaveLength(64)
    expect(hash).not.toContain("@")
    expect(hash).toBe(recipientHash("finance@example.com"))
  })

  it("sends nothing when there is no finance or admin account", async () => {
    const send = vi.fn()

    const summary = await runDisputeDeadlines(deps({ recipients: async () => [], send }))

    expect(summary.sent).toBe(0)
    expect(send).not.toHaveBeenCalled()
  })

  it("puts the order number and the amount in the email, and no address", async () => {
    let body = ""

    await runDisputeDeadlines(
      deps({
        send: async (input) => {
          body = `${input.html} ${input.text}`
          return { ok: true, messageId: "m1" }
        },
      }),
    )

    expect(body).toContain("AFV-2026-0042")
    expect(body).toContain("₦12,500")
    expect(body).not.toContain("buyer@example.com")
  })
})
