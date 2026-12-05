# End-to-end tests for the money loop

This document is the reference for the browser-level and SQL-level safety net
around money: payment, split, commission, hold, payout, refund, download access
and the authorization boundaries around all of them.

It answers four questions:

1. What this sandbox could and could not run when the suite was written (Part A).
2. How to run everything locally.
3. Which scenario proves which go/no-go item from Launch Plan section 7.
4. What is deliberately not covered here, and where it is covered instead.

---

## Part A: feasibility probe (what this sandbox actually has)

Probed on 2026-12-05 before any test was written, so the plan is based on
measurements rather than hope.

| Capability | Result | Notes |
| --- | --- | --- |
| Docker | **absent** | no `docker` binary and no `/var/run/docker.sock` |
| Docker Compose | **absent** | no `docker-compose` |
| Supabase CLI | **downloadable, cannot run the stack** | `npx supabase@latest --version` answers `3.5.0`; `supabase start` needs Docker, which is absent |
| PostgreSQL server | **present and starts** | PostgreSQL 15.19 (Debian), `pg_ctlcluster 15 main start`, superuser `postgres` reachable over the local socket |
| `psql` client | **present** | 15.19 |
| Node | **present** | v24.22.1 |
| pnpm | **present** | 12.21.0 global; the repo pins `pnpm@12.3.4` and `npx -y pnpm@12.3.4` works |
| npm registry reachable | **yes** | `pnpm install --frozen-lockfile` completes in ~8s from a warm store |
| GitHub releases reachable | **yes** | needed for the optional hand-rolled stack below |
| `npx playwright install chromium` | **yes** | Chrome Headless Shell 159.0.8154.6 + FFmpeg downloaded (~126 MiB) |
| Headless Chromium launch | **yes** | a page was rendered and read back in a real launch |
| `pnpm typecheck:ratchet` | **yes** | 10 errors, matching the committed baseline |
| `pnpm test` | **yes** | 196 files / 4086 tests pass, 8 files / 14 tests skipped |
| `pnpm build` | **yes, with the full public env** | see the CI gap below |
| CPU / RAM / disk | 1 vCPU, 675 MiB RAM, 512 GiB disk | the RAM ceiling is the reason the app is built, not run under load, in this sandbox |

### The consequence for the three layers

The app needs Supabase, which is Auth + PostgREST + Postgres. Without Docker the
Supabase CLI cannot start that stack. So the layers are split by what is certain
rather than by what is ideal:

**Layer 1, SQL-level money loop. Certain. Required.**
`supabase/tests/money_loop_test.sh` drives the real SQL functions against a real
Postgres, in the same style as the other harnesses. This is the layer that
actually executes here, and it is the layer that proves the arithmetic:
split, ledger balance, idempotence, hold, release, withdrawal, refund clawback.

**Layer 2, static guards. Certain. Required.**
Vitest route inventory, the unauthenticated sweep and the migration-hygiene test.
These run in `pnpm test`, so they run in CI on every pull request with no
services at all.

**Layer 3, Playwright against the real app. Required in the repository and CI.**
The specs, the fake Paystack and Brevo servers and the runner are committed and
typechecked. Whether they executed in this sandbox is stated in
`docs/e2e-findings.md` and in the report that accompanied this work; the honest
answer is recorded there, not assumed here.

### A Supabase-equivalent stack without Docker

Supabase local is Postgres, GoTrue (Auth) and PostgREST. The last two ship as
static binaries and both were confirmed to download and run in this sandbox
(PostgREST 16.6, GoTrue 2.199.0). `scripts/e2e/run.mjs` therefore has two modes:

* `--stack=supabase` (the default, and what CI uses): `supabase start`.
* `--stack=native`: a local Postgres plus the two binaries, for a sandbox with
  no Docker.

`--stack=native` is a best-effort path for this sandbox only. CI uses the real
Supabase CLI, which is the supported route and the one that matches production.

### A CI gap found while probing, not a money bug

`pnpm build` needs the whole public environment (`NEXT_PUBLIC_APP_ENV`, all five
host names, the Supabase URL and anon key). `.github/workflows/ci.yml` sets only
`NEXT_PUBLIC_APP_URL`, so its build step fails at page-data collection with
`NEXT_PUBLIC_APP_ENV: is required`. This is recorded in
`docs/e2e-findings.md`. The new `e2e.yml` sets the full placeholder set, and
`ci.yml` now sets it too: without that one change the required check could never
be green, which would make the branch protection rule in the last section
useless. Revert that block if you would rather keep `ci.yml` untouched.

## Running it locally

```bash
cp .env.e2e.example .env.e2e      # fake values only; nothing here is real
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium

node scripts/e2e/run.mjs          # the whole loop
node scripts/e2e/run.mjs --keep   # leave the app and fakes running afterwards
```

`run.mjs` does, in this order:

1. reads `.env.e2e` (and refuses to start if `E2E_MODE` is not `1`, or if the
   Paystack key is not a `sk_test_` key, or if the Supabase URL is not local);
2. starts the fake Paystack and fake Brevo servers on fixed ports;
3. starts the database: `supabase start` and `supabase db reset --no-seed`, or
   `--stack=native` for a sandbox with no Docker;
4. builds and starts the app with the E2E environment, and waits for `/api/health`;
5. runs Playwright;
6. tears everything down, unless `--keep`.

Only two things are needed to run one scenario by hand: the fakes and the app.
Start them with `--keep`, then:

```bash
pnpm exec playwright test tests/e2e/03-duplicate-webhooks.spec.ts
```

## What each fake does

**Fake Paystack** (`tests/e2e/support/fake-paystack.ts`, plain `node:http`, no
dependency) answers the calls the app actually makes, in the shapes
`lib/paystack` parses:

| Endpoint | What it does |
| --- | --- |
| `POST /transaction/initialize` | Creates a transaction and returns an `authorization_url` pointing at its own pay page |
| `GET /transaction/verify/:reference` | The transaction, or the amount a test forced with the control API |
| `POST /transfer`, `GET /transfer/verify/:reference` | A transfer, forced to succeed or fail |
| `GET /balance` | The balance the admin screens read |
| `POST /refund` | A refund record |
| `GET /transaction` | The list, with the pagination the reconciliation walk uses |

Its pay page has a **Pay** and a **Fail** button. Pay marks the transaction
successful, delivers a correctly signed `charge.success` to the app, and then
redirects to the app's callback URL exactly as Paystack does. Fail leaves the
transaction abandoned.

The control API is for tests only: `set-verify-amount` (the amount-mismatch
case), `fail-next-transfer`, `set-transaction-status`, and `fire`, which signs a
body with HMAC-SHA512 over the raw bytes using the test secret and posts it to
the app. It can deliver `charge.success`, `transfer.success`, `transfer.failed`,
`transfer.reversed`, `refund.*`, `charge.dispute.create` and
`charge.dispute.resolve`.

**Fake Brevo** (`tests/e2e/support/fake-brevo.ts`) records every
`POST /v3/smtp/email` in memory: subject, a SHA-256 of the recipient (never the
address), the HTML and the text. A control API reads the last email for a
recipient hash, counts them, and can make the next send fail. Tests read a
one-time code or a link out of the body with `tests/e2e/support/email.ts`, and
never print it.

**The contract test** (`tests/e2e/support/fakes.contract.test.ts`) is the reason
to trust the fakes: it drives the app's own `createPaystackClient`,
`createPaystackTransfers`, `createFinanceClient` and `sendEmail` against them, so
the app's own Zod schemas are what validates every fake response. It runs in
`pnpm test`.

## Scenarios and the go/no-go checklist

Section 7 of the launch plan needs five things proven. This is where each is
proven, and by what.

| Go/no-go requirement | Playwright scenario | SQL harness |
| --- | --- | --- |
| A real payment produces the correct sale, fee, commission and payout records | `01-happy-path`, `06-refund`, `07-payout-lifecycle` | yes |
| A repeated webhook does not double-count | `03-duplicate-webhooks` | yes (pay twice) |
| No unauthenticated route returns private data | `10-authorization-matrix`, plus the Vitest sweep | — |
| Withdrawal approval and payout logging work end to end | `07-payout-lifecycle` | yes |
| Emails send | `01-happy-path` (receipt once), `07` (step-up code) | — |

Every scenario, and the item it proves:

1. `01-happy-path` — attribution, checkout, payment, return page, receipt,
   ledger equals the split, held commission, entitlement, one email, and both
   dashboards.
2. `02-tab-closed` — the webhook completes the order when the buyer never returns.
3. `03-duplicate-webhooks` — the same charge three times and a refund in between:
   one paid transition, one set of entries, one entitlement, one email.
4. `04-bad-signature` — a tampered body, a wrong key and an amount mismatch all
   leave the order unfulfilled with no ledger entries.
5. `05-downloads` — the counter, the limit, a refunded order, and a stranger.
6. `06-refund` — reversing entries that balance, the commission clawed back, the
   entitlement revoked, the notice sent.
7. `07-payout-lifecycle` — hold, availability after the clock, request, step-up
   code from the fake inbox, below-minimum and over-balance refusals, staff
   approval, one transfer, settlement, a failed transfer returning the money, a
   duplicate transfer webhook, and a bank-detail change freezing withdrawals.
8. `08-fraud-rules` — a vendor buying through its own link, and a bot click.
9. `09-disputes-reconciliation` — the dispute in the admin queue, the three cron
   endpoints with and without the secret, and a planted mismatch.
10. `10-authorization-matrix` — every role against every host.
11. `11-rate-limit` — repeated sign-in attempts refused.
12. `12-public-smoke` — the six public pages, 200, no console errors.

## Adding a scenario

1. Add `tests/e2e/NN-name.spec.ts` using the fixtures in
   `tests/e2e/support/fixtures.ts` (`admin`, `paystack`, `brevo`, `world`,
   `makeUser`, `signIn`). Every test gets its own `world`, so tests are
   independent and parallel-safe.
2. Make your own data. Never rely on another test's order, user or product.
3. Reach the database only through `tests/e2e/support/supabase.ts`. If a helper
   is missing, add one there; do not write a new production endpoint to make a
   test possible.
4. Assert the money, not the markup: the ledger, the entitlement, the email
   count. Read a page only where the page is the thing being tested.
5. Add the scenario and the go/no-go item it proves to the table above.
6. If it finds a real bug, do not fix it here. Record it in
   `docs/e2e-findings.md` with reproduction steps, mark the test as a known
   failure with `test.fixme("reason")`, and keep going.

## Known gaps, and what is not covered

* **The browser checkout form is blocked by Turnstile.** With no
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY` the widget calls `onError`, and the server
  verifier fails closed without `TURNSTILE_SECRET_KEY`. Unblocking it needs a
  third guarded seam for the siteverify URL, which is outside the production
  changes this work was allowed to make. Scenarios therefore create the order
  through the real `create_order` function and drive the payment through the
  signed webhook, which is the same path the browser ends on. The form itself,
  the Turnstile widget and the redirect from checkout are **not** covered.
* **Real Paystack behaviour is not covered.** Timeouts, rate limits, a real
  decline, the real dispute evidence upload, real settlement timing. Those stay
  in the Dec 27 dress rehearsal with one real, small payment.
* **Real email delivery is not covered.** The fake proves the app sends the right
  message once; it says nothing about deliverability, sender reputation or
  bounces.
* **Real bank transfers are not covered.** The fake proves the app asks for one
  transfer with a stable reference and handles success, failure and reversal. It
  cannot prove Paystack's own bank rails.
* **The `--stack=native` path is best-effort.** CI uses the real Supabase CLI.
* **The public smoke test asserts no console errors.** A third-party script that
  logs an error on a slow network will fail it; that is deliberate, and the fix
  is to make the script quiet, not to loosen the test.

## For the owner: making the checks required on main

Both workflows run on `pull_request` already. To make them block a merge:

1. Open the repository on GitHub and go to **Settings**.
2. In the left sidebar choose **Branches** (under "Code and automation").
3. Under **Branch protection rules**, click **Add branch protection rule** (or
   edit the existing rule for `main`).
4. In **Branch name pattern** enter `main`.
5. Tick **Require a pull request before merging**.
6. Tick **Require status checks to pass before merging**, then
   **Require branches to be up to date before merging**.
7. In the search box under the status checks, add both:
   * **Typecheck, test and build** (from `ci.yml`)
   * **E2E** (from `e2e.yml`)
8. Click **Create** (or **Save changes**).

The check names appear in that list only after each workflow has run at least
once on a pull request, so open the pull request first, let both run, then add
them.

Note: branch protection rules on a private repository need GitHub Pro, Team or
Enterprise. On the Free plan the same list is available under **Settings →
Rules → Rulesets**, which works on a private repository.

## Results in the sandbox that built this (5 December 2026)

No Docker and no Supabase CLI, so the Auth + PostgREST + Postgres stack could not
be started. Everything that does not need it was run for real. Nothing below is
estimated.

### Ran for real

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | passes |
| `pnpm typecheck:ratchet` | 10 errors, matching the baseline (no new ones) |
| `pnpm test` | 201 files, 4293 tests passed, 14 skipped, 0 failed |
| `pnpm build` | compiles, 66 static pages |
| `supabase/tests/money_loop_test.sh` | 71 passed, 0 failed, in 3 seconds |
| Fake providers contract test | 16 passed (the app's own clients against the fakes) |
| Playwright, all 36 tests | 11 passed, 16 skipped, 9 failed |

The 11 real Playwright passes: all six public pages (200, no console errors), the
three cron endpoints refusing a missing and a wrong secret, and four anonymous
authorization rows (account, affiliate, merchant and admin hosts all refused).

The 9 failures are every scenario that needs the database. They fail in fixture
setup (createUser against a Supabase that is not there), not in an assertion.
They are expected to pass in CI, which does start the stack.

The 16 skips are declared `test.fixme` with the Turnstile reason from
`docs/e2e-findings.md` finding 3.

### Per scenario

| # | Scenario | Status here | Why |
| --- | --- | --- | --- |
| 1 | 01-happy-path, records | not run | needs the database |
| 1b | 01-happy-path, return page | known failure | Turnstile blocks the checkout form |
| 2 | 02-tab-closed | not run | needs the database |
| 3 | 03-duplicate-webhooks | not run | needs the database |
| 4 | 04-bad-signature | not run | needs the database |
| 5 | 05-downloads | known failure | Turnstile blocks sign-in |
| 6 | 06-refund | not run | needs the database |
| 7 | 07-payout-lifecycle | not run | needs the database |
| 8 | 08-fraud-rules | not run | needs the database |
| 9 | 09-disputes, dispute | known failure | Turnstile blocks sign-in |
| 9b | 09-disputes, cron secrets | passed | ran against the real app |
| 10 | 10-authorization, anonymous | passed (4) | ran against the real app |
| 10b | 10-authorization, signed in | known failure | Turnstile blocks sign-in |
| 11 | 11-rate-limit | known failure | Turnstile blocks sign-in |
| 12 | 12-public-smoke | passed (6) | ran against the real app |

A "not run" row is not a pass. The first CI run on the pull request is the first
time those nine execute end to end.
