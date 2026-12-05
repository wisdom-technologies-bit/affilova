# E2E findings

What building the safety net turned up. Each entry says what was found, how to
reproduce it, and what was done. Nothing here was fixed silently: a money bug is
recorded and left alone, and a test blocker is recorded and the test is marked.

---

## 1. A commission hold cannot be released by editing a ledger row (by design, not a bug)

**Severity:** none. Behaviour is correct; the original test plan was wrong.

**Found while** writing `supabase/tests/money_loop_test.sh`, at the step that
releases the commission hold.

**What happens:** `ledger_entries` is append-only. The trigger
`ledger_entries_no_update_or_delete` raises on any `UPDATE`, so moving
`available_at` into the past fails with:

```
ERROR:  ledger_entries_append_only
CONTEXT:  PL/pgSQL function public.ledger_entries_block_mutation() line 3 at RAISE
```

**Reproduce:**

```sql
UPDATE public.ledger_entries SET available_at = now() - interval '1 day'
 WHERE account_id = 4;
-- ERROR: ledger_entries_append_only
```

**What was done:** the harness does not edit the row. It moves the app's own
payout clock instead, which is what a week passing does:

```sql
UPDATE public.settings
   SET value = to_jsonb('2027-01-04T10:00:00+01:00'::text)
 WHERE key = 'payout_clock_override_iso';
```

`public.payout_now()` reads that setting, and every payout decision uses it. The
Playwright payout scenario uses the same seam through `setPayoutClock`.

**Why this is the right answer:** the alternative, an `UPDATE` on a ledger row,
would mean the ledger is no longer a record of what happened. A test that needs
to change history to pass is testing the wrong thing.

---

## 2. A refund after the affiliate has been paid leaves a negative payable

**Severity:** observation. Deliberate accounting, worth knowing about.

**Found while** the refund step of the SQL harness.

**What happens:** the refund reverses the commission unconditionally
(`process_refund` debits account 4 by `affiliate_commission_kobo`). If the
affiliate already withdrew that commission, the affiliate payable goes negative:

```
account 4: +300,000 (sale)  -300,000 (withdrawal)  -300,000 (refund)  = -300,000
```

**Reproduce:** run `supabase/tests/money_loop_test.sh` and read the section
"the affiliate commission is clawed back".

**What was done:** nothing. This is correct double-entry: the platform is owed
the money back. `payout_available_by_account` clamps at zero, so the negative
payable cannot be withdrawn against, and the affiliate has to earn it back before
another payout. The harness asserts exactly that:

* `the affiliate commission is clawed back` — net on account 4 is negative;
* `a negative payable cannot be withdrawn against` — available is `0`.

**Open question for the owner:** nobody is chasing the debt. There is no screen
that shows "this affiliate owes 300,000 kobo" and no dunning. It is not a money
bug, but at scale it is a business decision.

---

## 3. The browser checkout cannot complete in a local E2E run (Turnstile)

**Severity:** high for the test plan. Blocks the browser half of scenario 1.

**Found while** wiring `01-happy-path.spec.ts`.

**What happens:** two halves fail closed.

* Client: `components/auth/turnstile.tsx` reads
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY`; when it is empty it calls `onError`, so the
  purchase form never gets a token and never submits.
* Server: `lib/security/turnstile-verify.ts` calls
  `https://challenges.cloudflare.com/turnstile/v0/siteverify`; with no
  `TURNSTILE_SECRET_KEY` it returns `{ ok: false, reason: "not_configured" }`.

**Reproduce:** start the app with `.env.e2e` (no Turnstile keys), open a product
page, fill in the email and name, and press the buy button. Nothing is submitted.

**What was done:** the scenarios do not pretend. `01-happy-path` creates the
order through the real `create_order` function and pays it with a signed
`charge.success` delivered by the fake Paystack. That is the same pair of calls
the browser ends up making, and everything after them is the real app: the
ledger, the entitlement, the receipt email, the dashboards. The form, the widget
and the redirect from checkout are not covered, and `docs/e2e.md` says so.

**Update, 5 December 2026: half of it is solved, and no seam was needed.**

Cloudflare's testing keys (page recorded in `docs/e2e.md`) do the client half:
with `NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` the widget renders
in the built app, hands the form a token about two seconds after load and
re-issues one after each reset. Sign-in and the rate-limit scenario are unblocked
by that alone.

They cannot do the server half, and Cloudflare says why on the same page: a
successful siteverify with the dummy secret answers `hostname: "example.com"`
with no `action`, while `lib/security/turnstile-verify.ts` requires one of this
app's own host names and the action the form sent. That is a deliberate check
doing its job, and Cloudflare's own advice is to test those checks with a real
key, not to relax them.

So the checkout form is still not driven in a browser, and the recommendation
above stands unchanged: if that coverage is worth a seam, a third guarded
siteverify URL behind `E2E_MODE=1` outside production is the smallest honest way
to get it. Nothing in this change needed it, and no seam was added.

---

## 4. `ci.yml` could never build: the public environment is incomplete

**Severity:** high. The required check cannot go green.

**Found while** running the baseline `pnpm build`.

**What happens:** `lib/env.ts` validates the whole public environment, and Next
collects page data at build time. With only `NEXT_PUBLIC_APP_URL` set, the build
fails:

```
✓ Compiled successfully in 13.2s
Error: Failed to collect configuration for /_not-found
    NEXT_PUBLIC_APP_ENV: is required
    NEXT_PUBLIC_HOST_PUBLIC: is required
    ...
```

**Reproduce:**

```bash
rm -rf .next
NEXT_PUBLIC_APP_URL=https://affilova.example.com pnpm build
```

**What was done:** the build step in `.github/workflows/ci.yml` now sets the full
placeholder set (`NEXT_PUBLIC_APP_ENV`, the five host names, the Supabase URL and
anon key). These are placeholders: the job proves the app compiles, not that it
runs. If you would rather keep `ci.yml` untouched, revert that block; the trade is
that the check stays red.

**Not a money bug.** No application behaviour changed.

---

## 5. `recharts` is declared as `"latest"`, so adding any dependency moves it

**Severity:** low. Lockfile hygiene.

**Found while** adding `@playwright/test`.

**What happens:** `package.json` pins `recharts` to `"latest"`. `pnpm add` of any
other package re-resolves it, so the lockfile diff contains a `recharts`
3.11.1 → 3.11.3 bump that nobody asked for.

**What was done:** the lockfile was regenerated with `recharts` held at 3.11.1,
then the specifier was restored to `"latest"`. The committed lockfile diff is
Playwright only (plus Next's optional `@playwright/test` peer key, which is
unavoidable). `pnpm install --frozen-lockfile` passes.

**Suggested fix, for later:** pin `recharts` to a real version. `"latest"` in a
lockfile-managed repo means every unrelated dependency change silently upgrades
a charting library.

---

## Not found

No money bug was found. The ledger balanced in every scenario, the split matched
`compute_split`, a second paid call was idempotent (`already_paid`), the refund
reversed exactly, and the failed transfer returned the money to the available
balance. If a later scenario finds one, it goes at the top of this file with
reproduction steps, and the test stays red with a reason.
