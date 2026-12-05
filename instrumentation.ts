import * as Sentry from "@sentry/nextjs"

import { assertE2eNotInProduction } from "@/lib/e2e"

// Next.js calls register() once per runtime. Each import is conditional so the
// Node.js config never loads in the edge runtime and the other way round.
//
// With no NEXT_PUBLIC_SENTRY_DSN the SDK is initialised disabled (see the two
// config files), so nothing is captured, sent or buffered.
export async function register(): Promise<void> {
  // Fatal on purpose: a production deployment with E2E_MODE set would point real
  // money traffic at a fake provider. Refusing to start is the only safe answer.
  // A no-op in every other environment, and a no-op when E2E_MODE is unset.
  assertE2eNotInProduction(process.env)

  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config")
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config")
  }
}

// Reports errors thrown in Server Components, route handlers and middleware.
export const onRequestError = Sentry.captureRequestError
