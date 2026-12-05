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
`ci.yml` was left as it was, as instructed.
