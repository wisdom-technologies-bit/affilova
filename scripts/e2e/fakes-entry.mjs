import { startFakeBrevo } from "../../tests/e2e/support/fake-brevo.ts"
import { startFakePaystack } from "../../tests/e2e/support/fake-paystack.ts"

// Starts both fake providers and keeps them up until the runner stops them.
//
// Plain .mjs so Node runs it with no build step: the two .ts modules it imports
// are type-stripped by Node itself (22.6 and later). The fakes therefore need no
// dependency and no compilation.
//
// It prints one line of JSON on stdout when both are listening, so the runner
// knows when to start the app. Nothing secret is printed: the keys come from the
// environment and are never echoed.

function required(name) {
  const value = process.env[name]

  if (value === undefined || value.trim() === "") {
    throw new Error(`the fake servers need ${name}`)
  }

  return value
}

async function main() {
  const appPort = process.env.E2E_APP_PORT ?? "3000"
  const paystackPort = Number(process.env.E2E_FAKE_PAYSTACK_PORT ?? "4010")
  const brevoPort = Number(process.env.E2E_FAKE_BREVO_PORT ?? "4011")

  const paystack = await startFakePaystack({
    appWebhookUrl: `http://127.0.0.1:${appPort}/api/paystack/webhook`,
    secretKey: required("PAYSTACK_SECRET_KEY"),
    ...(process.env.PAYSTACK_WEBHOOK_SECRET === undefined
      ? {}
      : { webhookSecret: process.env.PAYSTACK_WEBHOOK_SECRET }),
    port: paystackPort,
  })

  const brevo = await startFakeBrevo({ port: brevoPort })

  process.stdout.write(
    `${JSON.stringify({ ready: true, paystack: paystack.url, brevo: brevo.url })}\n`,
  )

  const shutdown = () => {
    void Promise.all([paystack.close(), brevo.close()]).then(() => {
      process.exit(0)
    })
  }

  process.on("SIGTERM", shutdown)
  process.on("SIGINT", shutdown)
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "unknown error"
  process.stderr.write(`the fake servers could not start: ${message}\n`)
  process.exit(1)
})
