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
| Turnstile test sitekey in a real browser | **yes** | `1x00000000000000000000AA` rendered in the built app and handed the sign-in form a token in ~2s, with no console error |
| Cloudflare siteverify with the test secret | **reachable, but answers a placeholder** | `1x0000000000000000000000000000000AA` answers `success: true` with `hostname: "example.com"` and no `action`; see the Turnstile section below |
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

`--stack=native` is a best-effort path for this sandbox only, and it is not
enough on its own: it starts the two binaries but does not create the `auth`
schema, the Supabase roles or the JWT pair that the app and the fixtures need, so
no scenario can run against it. CI uses the real Supabase CLI, which does all of
that; that is the supported route and the one that matches production.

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
10. `10-authorization-matrix` — every role against every app, each app chosen
    the way the app itself chooses one (see the note under the scenario table).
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

* **The checkout form is not covered, and the reason is Turnstile's own.** The
  widget now runs — the suite renders it with Cloudflare's test sitekey, which
  passes in a real browser — so the form gets a token and submits. The token is
  then redeemed by *this app* against Cloudflare's siteverify, and a successful
  redemption with a test secret always answers `hostname: "example.com"` with no
  `action`, while `lib/security/turnstile-verify.ts` requires action `checkout`
  on one of this app's own host names. Cloudflare says so on the page recorded
  below and recommends testing those checks with a real key. The checkout is
  therefore driven one layer below the form: `create_order`, then the signed
  `charge.success`, then the return page in a real browser. The form, its widget
  and the redirect from checkout are not covered by any scenario.
* **Real Paystack behaviour is not covered.** Timeouts, rate limits, a real
  decline, the real dispute evidence upload, real settlement timing. Those stay
  in the Dec 27 dress rehearsal with one real, small payment.
* **Real email delivery is not covered.** The fake proves the app sends the right
  message once; it says nothing about deliverability, sender reputation or
  bounces.
* **Real bank transfers are not covered.** The fake proves the app asks for one
  transfer with a stable reference and handles success, failure and reversal. It
  cannot prove Paystack's own bank rails.
* **The `--stack=native` path is best-effort, and currently not enough.**
  `scripts/e2e/run.mjs --stack=native` starts a Postgres and the GoTrue and
  PostgREST binaries, but it does not create the `auth` schema, the Supabase
  roles or the JWT pair the app and the fixtures need, so no scenario can run
  against it. CI uses the real Supabase CLI, which does all of that; that is the
  supported route.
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

## Choosing an app in a test, without a host name

The app serves five front ends from one deployment and picks one from the request
host (`lib/host-routing.ts`): `NEXT_PUBLIC_HOST_ACCOUNT`, `_AFFILIATE`,
`_MERCHANT`, `_ADMIN`, and the public marketing site for anything else. A local
run has one address, `127.0.0.1:3000`, so every request would be the public site.

The router has a second, guarded way in, and the suite uses it rather than
inventing one: a request that names an app in the `affilova_app` cookie is
treated as that app. The cookie is only honoured when the request host is itself
one of the configured hosts or a loopback address, and it is refused outright in
production — `lib/host-routing.test.ts` holds both rules.

`selectApp(context, env, "admin")` in `tests/e2e/support/fixtures.ts` sets that
cookie, so a scenario can ask "what does the admin app say to a customer?" on a
single address. Two things follow, and both matter:

* `/hosts/admin` is **not** a URL a browser can reach: `proxy.ts` answers 404 for
  every `/hosts/*` request. A test that asks for `/hosts/admin` and expects 200
  can never pass, whatever the roles are. The matrix used to; it now goes through
  the cookie like the app itself does.
* A refusal can be a redirect to `/sign-in` (not signed in) or to `/start` (the
  role chooser, for a signed-in person without the permission), or a 403/404.
  The matrix counts all four as refused and a 200 as the bug.

## Turnstile: Cloudflare's test keys, and what they do not cover

The page read for this, on 5 December 2026:

**<https://developers.cloudflare.com/turnstile/troubleshooting/testing/>**

Cloudflare publishes fixed key pairs for exactly this purpose. The two this suite
uses are the "always passes" pair:

| Key | Value | What Cloudflare says it does |
| --- | --- | --- |
| Sitekey | `1x00000000000000000000AA` | always passes; the widget renders visibly and is not interactive |
| Secret | `1x0000000000000000000000000000000AA` | siteverify always answers `success: true` |

Where they live, and where they must never live:

* `.env.e2e.example` — the committed template for a local or CI run.
* `scripts/e2e/run.mjs` — it passes the whole `.env.e2e` to the app it starts, so
  the keys reach both the browser bundle and the server.
* **Nowhere else.** Not `.env.example`, not `.env.local`, not a Vercel project.
  `lib/env.ts` refuses a deployment that mixes a test key with a live one, and
  `tests/e2e/support/turnstile-keys.test.ts` holds that rule to the letter: the
  dummy secret is refused when `NEXT_PUBLIC_APP_ENV=production`, and refused when
  `VERCEL_ENV=production` (and for preview and development, which Cloudflare
  treats as non-production too).

### What the test keys prove, measured

The widget, in a real browser, in the built app: with
`NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` the sign-in form's
button went from disabled to enabled about two seconds after load, which only
happens when the widget has handed over a token, and the console was clean. So
the form can be submitted, and the widget resets and re-issues a token between
attempts. That is what unblocks sign-in for `05`, `09`, `10` and `11`.

The verification call, against Cloudflare, with the dummy secret, is a different
answer. Siteverify does succeed, but the success it returns describes the
placeholder rather than this app:

```json
{ "success": true, "hostname": "example.com", "error-codes": [] }
```

Cloudflare's own note on that page says it plainly: *"The dummy secret key ...
will always pass with a hostname of example.com. If you are testing a specific
hostname or action, you will need to use a real key."* This app's verifier
(`lib/security/turnstile-verify.ts`) requires exactly those two things: the
response's hostname must be one of the app's own hosts, and its action must be
the one the form sent (`checkout`, `sign-in`, `sign-up`, `password-reset`). A
dummy-key success fails both checks and is refused.

**So: the widget is unblocked, the server-side redemption of a checkout token is
not.** No seam was added to work around it, because the workaround Cloudflare
recommends is a real key in a test project, not a code change. The consequence is
recorded per scenario below: the checkout form itself is not covered by any
scenario, and `05`/`10`/`11` are covered because sign-in only needs the widget to
issue a token: `app/auth/actions.ts` never calls the verifier. Worth knowing when
reading the rest of this: that makes the sign-in widget a client-side gate, so a
script that posts the form directly is not challenged. Checkout and the resend
form do redeem their tokens on the server. This is pre-existing behaviour, not
something this change altered, and it is recorded here because the suite is the
first thing that measured it.

## Results in the sandbox that built this (5 December 2026)

No Docker, so `supabase start` cannot run, and with it Auth, PostgREST and the
database functions. Everything that does not need them was run for real, against
the built app on `127.0.0.1:3000` with `.env.e2e`. Nothing below is estimated,
and no scenario is called a pass because it looks like it should pass.

### The checks

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | passes, lockfile up to date |
| `pnpm typecheck:ratchet` | 10 errors, matching the baseline: no new ones |
| `pnpm test` | 203 files, 4314 passed, 11 skipped, 0 failed (three consecutive runs) |
| `pnpm build` | compiles, 66 static pages, with the full public env |
| `pnpm exec playwright test` | **11 passed, 25 failed** — every failure is the missing stack, and each one says so in its message |

One run of `pnpm test` in the middle of this work reported a single failure that
did not reproduce in three full runs afterwards. It was not in the new tests
(those were run five times on their own, 18 assertions, all green); the most
likely cause is the fake providers' contract test binding a port while a leftover
server still held it. Recorded rather than smoothed over.

### Playwright, scenario by scenario

| # | Scenario | Here | In CI | Why here |
| --- | --- | --- | --- | --- |
| 1 | 01-happy-path, records | not run | expected to pass | needs the database |
| 1b | 01-happy-path, return page | not run | expected to pass | needs the database |
| 2 | 02-tab-closed | not run | expected to pass | needs the database |
| 3 | 03-duplicate-webhooks | not run | expected to pass | needs the database |
| 4 | 04-bad-signature (2 tests) | not run | expected to pass | needs the database |
| 5 | 05-downloads | not run | expected to pass | needs the database |
| 6 | 06-refund | not run | expected to pass | needs the database |
| 7 | 07-payout-lifecycle | not run | expected to pass | needs the database |
| 8 | 08-fraud-rules (2 tests) | not run | expected to pass | needs the database |
| 9 | 09-disputes, the dispute | not run | expected to pass | needs the database |
| 9b | 09-disputes, the cron secrets | **passed** | — | ran against the real app |
| 10 | 10-authorization, signed out (4) | **passed (4)** | — | ran against the real app |
| 10b | 10-authorization, signed in (11) | not run | expected to pass | needs the database |
| 10c | 10-authorization, no second factor | not run | expected to pass | needs the database |
| 11 | 11-rate-limit | not run | expected to pass | the limiter lives in Postgres; with no database the form only ever answers "Something went wrong", and the test refuses to read that as a pass |
| 12 | 12-public-smoke (6) | **passed (6)** | — | ran against the real app |

"Expected to pass in CI" is not "passed". The first run of the pull request is
the first time the 24 database-backed tests execute end to end, and the summary
step in `e2e.yml` prints exactly what happened, one row per scenario.

### What a failure should make the owner do

The summary is only useful if a red row means something. This is what each one
means, in the order they matter.

| Scenario | If it fails, the owner should |
| --- | --- |
| `01-happy-path` | Stop the launch. A sale that does not produce the split, the commission hold, the ledger, the entitlement or the receipt email is a money bug. Open the trace, find which record is missing, and treat it as a release blocker. |
| `01-happy-path`, return page | Check the return page and the order status it polls. A buyer who paid and sees a stuck "waiting" page will ask for a refund; it is a support-cost bug even when the money is right. |
| `02-tab-closed` | Check the webhook path itself, not the browser: the buyer closing the tab must never decide whether the order completes. |
| `03-duplicate-webhooks` | Stop the launch. Double-counting is the failure that costs real money twice. |
| `04-bad-signature` | Stop the launch, and treat it as a security incident rather than a bug: an unsigned or replayed body must never move money. |
| `05-downloads` | Check the counter and the refund revocation first. A buyer who can still download after a refund, or one who cannot download what they paid for, is a chargeback either way. |
| `06-refund` | Check that the reversing entries balance and the commission is clawed back before anything else; an unbalanced refund corrupts every later report. |
| `07-payout-lifecycle` | Stop payouts. A hold that releases early, a double transfer or a missing step-up code is money leaving before it is earned. |
| `08-fraud-rules` | Check self-referral first: a vendor earning commission on its own sale is a discount the platform did not agree to. |
| `09-disputes` | Check the queue is reachable and the deadline is right. A dispute nobody sees is money lost by default. |
| `09b`, the cron secrets | Check `CRON_SECRET` on the deployment at once. An open cron endpoint lets anyone trigger reconciliation or the deadline job. |
| `10-authorization` | Stop and fix before anything else ships. A 200 on an app the role should not reach is the whole boundary failing, not a flake. |
| `10c`, no second factor | Check `STAFF_MFA_ENFORCE` and the admin layout guard. Staff without a second factor on an admin page is the exact hole the rule exists to close. |
| `11-rate-limit` | Check the limiter is wired to sign-in and that Postgres is reachable from the app. Without it, password guessing is free. |
| `12-public-smoke` | Check the deploy, not the test: six public pages answering non-200 or logging a console error means the site a customer lands on is broken. |

### What the two remaining gaps are, so nobody hunts for them

* **The checkout form is not driven in a browser.** The order is created through
  the real `create_order` function and paid through the signed webhook, which is
  where the browser path ends up; the form, its Turnstile widget and the redirect
  from checkout are not covered, for the reason in the Turnstile section above.
* **`--stack=native` cannot run the suite.** It starts two binaries and nothing
  else. CI is the supported route.
