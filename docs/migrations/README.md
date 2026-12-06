# Database migrations

Short guide for running the SQL in this folder. No programming needed, but the
steps are exact: please follow them in order.

## What a migration file is

Each file in `supabase/migrations/` is a set of database instructions. Running it
once sets up that part of the database. Running it twice is safe: the files are
written to skip anything that already exists.

## Before you start

- Use the **STAGING** Supabase project. Never the production project.
- You need to be signed in to Supabase with access to that project.
- The SQL must be run in the Supabase **SQL Editor**, which runs as the project's
  `postgres` role. That role is allowed to change the database; ordinary app users
  are not.

## Before you run: check the extensions

The migration expects the `citext` and `pg_trgm` extensions to be either missing or
installed in the `extensions` schema. Check that first.

1. In **SQL Editor**, open a **New query**.
2. Paste this and click **Run**:

```sql
select extname, extnamespace::regnamespace as schema
from pg_extension
where extname in ('citext','pg_trgm');
```

3. Read the result. It must be **either**:

   - **no rows** (neither extension is installed yet: the migration will add both
     to the `extensions` schema), **or**
   - **both rows with `schema` = `extensions`**.

If either row shows any other schema (for example `public`), **stop**. Do not run
the migration. Send the query result to the project lead, because the extensions
have to be moved by someone with database access first.

## Step 1: run the migration

1. Open <https://supabase.com/dashboard> and pick the **staging** project.
2. In the left sidebar, click **SQL Editor**, then **New query**.
3. Open the file `supabase/migrations/20261112000100_foundation.sql` from the
   repository, copy **all** of it, and paste it into the editor.
4. Click **Run** (or press Ctrl/Cmd + Enter).
5. You should see **"Success. No rows returned."** A few "already exists,
   skipping" notices are normal and harmless.
6. Optional second run: click **Run** a second time to prove it is repeatable. It
   must also succeed with no red error.

If you get a red error, stop and send the whole error message back. Do not try to
fix it by editing the SQL yourself.

## Step 2: check that it worked

1. In **SQL Editor**, open a **New query**.
2. Copy all of `supabase/verify/20261112000100_foundation_verify.sql` and paste it.
3. Click **Run**.
4. The editor shows one small result table per check, each with a `check_name` and
   a `passed` column.
5. **Every `passed` must be `t` (true).** If even one is `f` (false), the migration
   did not apply correctly: stop and report which check is false.

This check file only reads the database. It changes nothing.

## Step 3: what got created

- `profiles`: one row per signed-up user (name, phone, avatar, verification level,
  account status).
- `user_roles`: what each user is allowed to be (customer, affiliate, vendor,
  admin, finance, support, moderator).
- `settings` and `settings_history`: platform-wide settings and a record of every
  change to them.
- `audit_log`: an append-only record of important actions. Rows can be added but
  never edited, deleted or emptied.
- `app_migrations`: the list of migrations already applied.
- A trigger on Supabase's own `auth.users` table that creates the profile and the
  customer role automatically when someone signs up.

The financial values seeded into `settings` (platform fee, hold days, VAT, minimum
withdrawal and so on) are **placeholders**. They are not approved business terms
and still need a decision from the owner.

## How to roll back

The bottom of the migration file contains a **commented-out rollback block** (every
line starts with `--`).

1. Open a new query in the SQL Editor.
2. Copy the block from the `BEGIN;` line through the final `COMMIT;` line, then
   delete the leading `--` and the space from every one of those lines, so it
   becomes runnable SQL. (Do not copy the lines above `BEGIN;`: they are only
   explanation.)
3. Read it before running it: it **drops all the tables this migration created, and
   all data in them**. On staging that is fine; on production it is a data loss.
4. Click **Run**, then re-run the migration file if you need the tables back.

The `citext` and `pg_trgm` extensions are deliberately left in place by the
rollback, because other things may depend on them.

## The second migration: the job queue (20261112000200_job_queue)

Run this one **after** `20261112000100_foundation.sql` has been applied and every
check in its verify file is `t`. It assumes the foundation is already there.

The steps are the same as above:

1. **Step 1**: copy all of `supabase/migrations/20261112000200_job_queue.sql`
   into a new SQL Editor query and click **Run**. It must succeed, and a second
   **Run** must also succeed.
2. **Step 2**: copy all of
   `supabase/verify/20261112000200_job_queue_verify.sql`, click **Run**, and check
   that every `passed` is `t`. This one has 16 checks.
3. **Step 3**: what it created:
   - `jobs`: the background work queue. One row per piece of work, with its type,
     payload, attempt count and status (`queued`, `running`, `done`, `failed`,
     `dead`).
   - `cron_heartbeats`: one row per scheduled endpoint, recording when it last
     ran, how long it took and whether it worked.
   - Six server-only functions: `enqueue_job`, `claim_jobs`, `complete_job`,
     `fail_job`, `release_job`, `record_heartbeat`. Only the server's service role
     can call them.
   - Staff can **read** both tables in the admin area. Nobody can write to them
     from the app; only the server does, through those functions.

The external scheduler setup is described in `docs/cron.md`. Nothing in this
migration needs a scheduler to be applied.

Its rollback block works the same way as the foundation's. One difference worth
knowing: it drops the **functions before the tables**, because `claim_jobs`
returns the `jobs` row type and the tables cannot be dropped while it exists. If
you edit that block, keep the functions first.

## The third migration: profile names from signup metadata (20261112000300)

Run this one **after** `20261112000100_foundation.sql` has been applied and every
check in its verify file is `t`. It does not depend on the job queue, but the
foundation is required: it replaces the signup trigger function that the
foundation created.

It changes one thing: `public.handle_new_user()`, the function behind the
`auth.users` signup trigger, now also copies `first_name` and `last_name` from
`raw_user_meta_data` into `public.profiles` and builds `display_name` from them.

The steps are the same as above:

1. **Step 1**: copy all of
   `supabase/migrations/20261112000300_profile_names_from_metadata.sql` into a
   new SQL Editor query and click **Run**. It must succeed, and a second **Run**
   must also succeed. It only replaces a function and adds a row to
   `app_migrations`, so it is quick and touches no data.
2. **Step 2**: copy all of
   `supabase/verify/20261112000300_profile_names_verify.sql`, click **Run**, and
   check that every `passed` is `t`. This one has 13 checks.
3. **Step 3**: what it changed:
   - The metadata is treated as untrusted text, because whoever signs up
     supplies it. A missing key, a JSON `null`, or a value that is not a string
     (a number, an object, an array) leaves that name empty instead of raising.
   - Names lose their control characters, are trimmed, and are cut to 100
     characters each.
   - `display_name` is "first last", or whichever of the two is present, or
     `NULL` when neither is.
   - The customer role insert, the `ON CONFLICT DO NOTHING` clauses, and the
     exception block that stops a failure here from blocking a signup are all
     unchanged.

Existing rows are not backfilled: users who signed up before this migration have
no names until they set them. There is no automatic way to recover names from
`auth.users` for those users.

Its rollback block works the same way as the others: strip the leading `-- ` from
every line between `BEGIN;` and `COMMIT;` and run it. It restores the previous
version of `handle_new_user()`, which leaves the three name columns empty for
future signups. It does **not** clear names already copied into `profiles`, and it
deletes no rows.

## The fourth migration: roles and onboarding (20261113000100)

Run this one **after** the foundation has been applied and every check in its
verify file is `t`. It does not depend on the job queue or on the profile names
migration, but it does use the foundation's `profiles`, `user_roles`,
`audit_log`, `set_updated_at()` and `is_staff()`, so the foundation has to be in
place first.

The steps are the same as above:

1. **Step 1**: copy all of
   `supabase/migrations/20261113000100_roles_onboarding.sql` into a new SQL
   Editor query and click **Run**. It must succeed, and a second **Run** must
   also succeed.
2. **Step 2**: copy all of
   `supabase/verify/20261113000100_roles_onboarding_verify.sql`, click **Run**,
   and check that every `passed` is `t`. This one has 29 checks.
3. **Step 3**: what it created:
   - `vendor_profiles`: the storefront side of an account (business name, store
     address, support email, phone, country, status).
   - `affiliate_profiles`: the promotion side (username, promotion channels,
     country, status).
   - `policy_acceptances`: one row per person, policy and version, recording what
     they accepted and a hash of their IP address. The raw address is never
     stored.
   - `is_reserved_handle(text)`: true for words that must not become a store
     address or a username (`admin`, `login`, `terms`, `null`, and so on). The
     list is a `CHECK` on both handles, so the database refuses them even if the
     form is bypassed.
   - `become_vendor(...)` and `become_affiliate(...)`: the only two ways a person
     gets the vendor or affiliate role. Each one writes the profile row, the role,
     the two policy acceptances and one `audit_log` entry in a single
     transaction, and each is callable by the server's service role only.

Nobody writes these tables from the app. A signed-in person can read their own
rows, and can change `business_name`, `support_email` and `phone` on their own
vendor row and `promotion_channels` on their own affiliate row. The store address
and the username cannot be changed once they are set.

The full rules, including the permission matrix, are in `docs/roles.md`.

**Two things to know before running it:**

- It is safe to run twice, like the others. The second run changes nothing.
- Its rollback block drops the two profile tables, the policy acceptances and the
  three functions. It drops the **tables before the functions**, because the
  `CHECK` constraints call `is_reserved_handle()` and the function cannot be
  dropped while a table that uses it exists. Keep that order if you edit it. It
  does **not** remove roles already granted in `user_roles`: taking somebody's
  vendor or affiliate role away is a separate decision, not a side effect of
  rolling back a schema change.

## The fifth migration: rate limits (20261113000200_rate_limits)

Run this one **after** `20261112000100_foundation.sql` has been applied and every
check in its verify file is `t`. It does not depend on the job queue or on the
profile names migration.

It adds a small rate limiter that lives in Postgres. Nothing else is installed:
no extra service and no extra bill.

The steps are the same as above:

1. **Step 1**: copy all of
   `supabase/migrations/20261113000200_rate_limits.sql` into a new SQL Editor
   query and click **Run**. It must succeed, and a second **Run** must also
   succeed.
2. **Step 2**: copy all of `supabase/verify/20261113000200_rate_limits_verify.sql`,
   click **Run**, and check that every `passed` is `t`. This one has 15 checks.
3. **Step 3**: what it created:
   - `rate_limits`: one row per (key, window) with a hit count. A key is a
     **hashed** identifier, so no IP address and no email address is ever stored
     in plain text.
   - `rate_limit_hit(key, limit, window_seconds)`: counts one hit and answers
     whether it is allowed, how many are left, and when the window resets. The
     window is fixed and rounds down to a boundary, so it rolls over on its own
     and no sweeper is needed.
   - `cleanup_rate_limits()`: deletes windows older than a day and reports how
     many rows went.
   - Both functions are SECURITY DEFINER with an empty `search_path`, and only
     the server's `service_role` can execute them.
   - The table has **row level security on and no policy at all**, so even a
     signed-in user reads nothing. There is no client write path either.

Where it is used: the four sign-in, sign-up, password-reset and password-update
server actions in `app/auth/actions.ts`, and the browser CSP report endpoint in
`app/api/csp-report/route.ts`. The `cleanup` cron job in `docs/cron.md` empties
old windows.

A limit of `N` allows the first `N` hits in a window and refuses the next one. The
counters are advisory safeguards, not business limits: if the database call fails
the sign-in actions still let the request through (`onError: "allow"`), because a
database hiccup must not lock everyone out of their account.

Its rollback block works the same way as the others: strip the leading `-- ` from
every line between `BEGIN;` and `COMMIT;` and run it. It drops the table and both
functions, so any rate limiting in progress is forgotten. Nothing else is
touched.

## The sixth migration: the catalog (20261114000100_catalog)

Run this one **after** the foundation and `20261113000100_roles_onboarding.sql`
have been applied and every check in their verify files is `t`. It uses the
foundation's `settings`, `audit_log`, `is_staff()`, `set_updated_at()` and the
`extensions` schema, and it points products at `vendor_profiles`.

It adds the product catalog: what a vendor sells, the private file behind it, the
images on the sales page, and every function that writes them.

The steps are the same as above:

1. **Step 1**: copy all of
   `supabase/migrations/20261114000100_catalog.sql` into a new SQL Editor query
   and click **Run**. It must succeed, and a second **Run** must also succeed.
2. **Step 2**: copy all of `supabase/verify/20261114000100_catalog_verify.sql`,
   click **Run**, and check that every `passed` is `t`. This one has 27 checks.
3. **Step 3**: what it created:
   - `product_categories`: the nine fixed categories. This is the only catalog
     table a signed-out visitor may read, and it holds no personal data.
   - `products`: title, address, descriptions, price in **kobo**, affiliate
     commission in basis points, refund window, download allowance, status and
     the review stamps. Search is a generated `tsvector` column with a GIN index,
     plus a trigram index on the title.
   - `product_files`: one row per private file, created **before** the upload and
     confirmed afterwards. `scan_status` stays `not_scanned`: no malware scanner
     is connected yet.
   - `product_images`: Cloudinary public ids and their metadata, with a partial
     unique index that allows exactly one cover per product.
   - Seventeen server-only functions: `create_product_draft`, `update_product`,
     `product_transition` (the state machine), `get_product_readiness`,
     `register_product_file`, `confirm_product_file`, `delete_product_file`,
     `add_product_image`, `remove_product_image`, `set_cover_image`,
     `list_stale_pending_files`, `purge_pending_file`,
     `log_product_file_admin_access`, and four small helpers.
   - Three settings: `refund_window_min_hours` (24),
     `product_commission_min_bps` (500) and `product_commission_max_bps` (8000).
     The functions read them with a fallback to the same values, so a missing row
     never blocks a vendor.
4. **Step 4 (optional)**: the Cloudflare R2 bucket needs a CORS rule before the
   browser can upload directly. See `docs/catalog.md`.

Nobody writes these tables from the app. A vendor reads their own rows, staff
read all of them, and everything else goes through a function called by the
server with the service role. `anon` cannot read products, files or images at
all, and no client role has `INSERT`, `UPDATE` or `DELETE` on any catalog table.

The product rules, the state machine, the file and image limits and the storage
key format are in `docs/catalog.md`.

Its rollback block drops the four tables, the seventeen functions, the enum and
the three settings rows. **Cloudinary assets and R2 objects are not deleted**: the
rows that held their keys are gone, so they have to be cleared out of the bucket
and the Cloudinary account by hand before or after running it.

## The seventh migration: malware scanning (20261115000100_malware_scanning)

Run this one **after** the catalog migration and its verify file are clean. It
reads `product_files` and the catalog functions, and replaces six of those
functions with the same definitions plus one rule each, so nothing else about
the catalog changes.

The steps are the same as above:

1. **Step 1**: copy all of
   `supabase/migrations/20261115000100_malware_scanning.sql` into a new SQL
   Editor query and click **Run**. It must succeed, and a second **Run** must
   also succeed.
2. **Step 2**: copy all of
   `supabase/verify/20261115000100_malware_scanning_verify.sql`, click **Run**,
   and check that every `passed` is `t`. This one has 23 checks.
3. **Step 3**: what it created:
   - `product_files.scan_status` now has eight values (`not_scanned`, `queued`,
     `scanning`, `clean`, `infected`, `rejected`, `needs_review`, `error`), and
     seven new columns record the verdict: `scan_detail`, `current_scan_id`,
     `scan_requested_at`, `scanned_at`, `scan_attempts`, `sha256`,
     `detected_mime`, `scan_engine` and `scan_signature_version`.
   - `file_scan_events`: one row per scanner answer, with a unique `scan_id`.
     This is what makes a repeated callback harmless.
   - Seven server-only functions: `request_file_scan`, `mark_file_scanning`,
     `record_scan_result`, `review_file_scan`, `list_files_due_for_scan`,
     `get_file_scan_info` and `get_file_scan_statuses`.
   - `get_product_readiness` and `product_transition` recreated with the scan
     gate: a product cannot be submitted, and staff cannot approve it, until
     every file is `clean`.
   - `log_product_file_admin_access` recreated so an admin download of an
     `infected` or `rejected` file raises `forbidden`.
   - Four settings: `scan_required` (true), `scan_rescan_days` (7),
     `scan_infection_suspend_threshold` (2) and `scan_stale_minutes` (30).
4. **Step 4**: set `SCANNER_URL`, `SCANNER_SHARED_SECRET` and
   `SCANNER_CALLBACK_SECRET` in the deployment. Until they are set, uploads are
   accepted and stay `not_scanned`, so nothing can be submitted for review. The
   scanner itself is deployed separately.

The scan policy, the state machine, the infection runbook and the environment
variables are in `docs/scanning.md`.

Its rollback block drops `file_scan_events`, the seven scan functions and the
scan columns, restores the four-value `scan_status` check and recreates the
catalog functions **without** the scan gate. Existing verdicts
are lost: run it only on a database you are willing to reset. Objects already
copied into `quarantine/` stay in the bucket.



The steps are the same as above:

1. **Step 1**: copy all of


## The checkout support migration (20261117000100_checkout_support)

Run this after `20261116000200_commerce_core.sql`. It is the database half of
taking money with Paystack: the record of webhook deliveries, the reads the
checkout and the scheduled jobs need, and the two markers a refund passes
through. It changes nothing that already exists.

### Run it

1. **SQL Editor**, **New query**, paste all of
   `supabase/migrations/20261117000100_checkout_support.sql`, click **Run**.
2. You should see **"Success. No rows returned."**
3. Run it a second time. It must also succeed: every statement is written to skip
   what already exists.
4. Then paste `supabase/verify/20261117000100_checkout_support_verify.sql` and run
   it. Every `passed` must be `t`. If one is `f`, stop and report which check.

### What it creates

- **`webhook_events`** — one row per webhook delivery, with the SHA-256 of the
  body and nothing else of the body. The unique key on
  `(provider, body_sha256)` is what makes a Paystack retry recognisable, so a
  delivery is never handled twice. Row level security is on and no browser role
  has any privilege on it.
- **`insert_webhook_event`** and **`finish_webhook_event`** — record a delivery
  and record its outcome. An outcome that is already final is never rewritten.
- **`get_order_by_reference`** — the order behind a Paystack reference, or null.
- **`fail_order`** — moves a *pending* order to failed with an audit row. A paid
  order is never touched.
- **`list_orders_needing_verification`** — pending orders between 10 minutes and
  24 hours old, oldest first, for the reconciliation job.
- **`find_open_refund`**, **`mark_refund_submitted`**, **`mark_refund_failed`** —
  the three steps of a refund after it is approved.
- **`purge_old_webhook_events`** — forgets deliveries older than 30 days.

All nine functions are `SECURITY DEFINER`, use `SET search_path = ''`, and are
callable only by `service_role`.

### How to check it worked

```sql
SELECT public.get_order_by_reference('afv_nothing_is_here');
```

That must return nothing (no rows). A row means a reference you did not expect.

```sql
SELECT count(*) FROM public.webhook_events;
```

`0` before the first Paystack event arrives, which is normal.

### Rolling it back

The file ends with a commented rollback block. Copy it, remove the leading
`-- ` from every line, and run it. It drops the table and the nine functions and
deletes the migration row. It does **not** touch orders, refunds, disputes or the
ledger: this migration never writes to them.

### What it does not do

It creates no page, no component and no route. It does not change any existing
function, so the commerce core behaves exactly as it did before.

## Creating the first admin

Every new signup is created as a `customer`. The first admin has to be added by hand,
once:

1. Sign up once in the app on the staging environment, so the user exists.
2. In Supabase, go to **Authentication > Users**, find that user and copy their
   **User UID** (a long UUID like `3f6c...`).
3. In **SQL Editor**, run this, replacing the UUID with theirs:

```sql
-- grant the first admin role (replace the UUID with the user's id from
-- Authentication > Users)
INSERT INTO public.user_roles (user_id, role)
VALUES ('<user uuid>', 'admin')
ON CONFLICT (user_id, role) DO NOTHING;
```

4. To check it worked:

```sql
SELECT user_id, role, status
FROM public.user_roles
WHERE role = 'admin';
```

Roles can also be revoked instead of deleted. Update the row's `status` to
`'revoked'` and the role stops counting immediately; set it back to `'active'` to
restore it. Do not delete rows from `user_roles` casually, since the history of who
was granted what is useful.

## The guest refunds migration (20261118000100_guest_refunds)

Run this after `20261116000200_commerce_core.sql`. It adds one function, so a
buyer who paid without an account can ask for a refund from the download link in
their receipt. Nothing that already exists is changed.

### Run it

1. **SQL Editor**, **New query**, paste all of
   `supabase/migrations/20261118000100_guest_refunds.sql`, click **Run**.
2. You should see **"Success. No rows returned."**
3. Run it a second time. It must also succeed.
4. Then paste `supabase/verify/20261118000100_guest_refunds_verify.sql` and run
   it. Every `passed` must be `t`. It has nine checks.

### What it creates

- **`request_refund_by_email(p_order uuid, p_email text, p_reason text)`** —
  returns `{ request_id, auto_approved }`, exactly like `request_refund`. The
  rules are the same (a paid order, a reason of 10 to 1000 characters,
  auto-approval while the product's refund window is open, one open request per
  order), with one difference: the caller proves ownership by passing the address
  the order was bought with, which must equal `orders.buyer_email` after trimming
  and lower-casing. A wrong address raises `forbidden`, and it is checked before
  the order's status so a stranger cannot learn anything about an order that is
  not theirs.
- A refund request it opens has `requested_by = NULL` (there is no session), and
  its audit row records `"via": "access_link"`.
- The function is `SECURITY DEFINER` with `search_path = ''`, and only
  `service_role` may execute it. `anon` and `authenticated` cannot.

A guest request is private by construction: the SELECT policies on
`refund_requests` all compare `requested_by` with `auth.uid()`, so a row with no
requester is readable by no signed-in buyer.

The signed-in path (`request_refund`) is untouched, so the dashboard keeps
working exactly as before.

### Rollback

The commented block at the end of the migration drops the function and the
`app_migrations` row. Refund requests it created are kept: they record what a
buyer actually asked for.

## The affiliate tracking migration (20261118000200_affiliate_tracking)

Run it the same way as the others: paste the file into the SQL Editor and press
Run. It is safe to run twice.

### What it creates

- `affiliate_product_access`: which affiliate may promote which product
  (`pending`, `approved`, `rejected` or `blocked`), and who decided.
- `affiliate_invites`: a vendor's invitation. Only the SHA-256 of the token is
  stored, so the link cannot be rebuilt from the table.
- `affiliate_links`: the `/r/<code>` links, with an optional custom alias.
- `affiliate_clicks`: one row per human click. **No client can read this table**;
  only the service role can.
- `affiliate_daily_stats`: clicks, orders, revenue and commission per day,
  affiliate, product and link.
- `risk_flags`: notes for staff about suspicious click patterns.

It also replaces `create_order` with an identical function whose only change is
that the affiliate must now pass `affiliate_can_promote` as well as the existing
"not the buyer, not the vendor" checks. Every other line is the same, which is
why the commerce harness still passes untouched.

### Checking it worked

Run `supabase/verify/20261118000200_affiliate_tracking_verify.sql`. Every row
must show `passed = t`. It checks that the six tables exist, that row level
security is on for all of them, that `anon` and `authenticated` cannot read the
clicks table, that no client can write anything here, that every function is
`SECURITY DEFINER` with an empty `search_path` and is executable by
`service_role` only, and that the policies are the expected ten.

The behaviour (links, invites, clicks, attribution, rollups, anomalies, RLS) is
covered by `supabase/tests/affiliate_tracking_test.sh`, which needs a throwaway
local database.

### Before you run it

Set `CLICK_HASH_SECRET` in the app's environment to 32 or more random
characters. Without it, `/r/<code>` answers a redirect to `/` instead of
recording a click: the route fails closed rather than storing an unsalted hash.

### Rollback

The bottom of the migration has a commented-out rollback block, like every other
migration. Uncomment it and run it to remove the six tables and the thirteen
functions it added. `create_order` is **not** restored by the rollback: the
previous version lives in `20261116000200_commerce_core.sql`, and re-running that
file puts it back.

## The affiliate read models migration (20261119000100_affiliate_read_models)

Run it after the affiliate tracking migration has been applied and every check in
its verify file is `t`. It adds no table and no data of its own: it is ten
functions that the affiliate and merchant screens read through, and one write
(the revoke of an invitation).

### What it creates

- `affiliate_marketplace(...)`: the products an affiliate may promote, with their
  own access state and link count. Live products of active vendors only, full
  text search with a trigram fallback for a typo, four sort orders, keyset pages
  capped at 30 rows.
- `affiliate_overview(...)`: clicks, unique clicks, orders, revenue, commission,
  conversion rate and earnings per hundred clicks for a range of whole Lagos
  days, plus the ledger balance (pending, available, total, negative).
- `affiliate_daily_series(...)`: one row per Lagos day, including days with no
  activity, so a chart has no missing days.
- `affiliate_link_stats(...)`: every link the affiliate owns, with its numbers in
  the range and its status.
- `affiliate_breakdown(...)`: the top 20 groups by `sub1`, `utm_source` or
  product. Orders are attributed through the click that started them.
- `affiliate_commission_list(...)`: the affiliate's commissions, newest first,
  with the hold end (`available_at`) read from the ledger.
- `vendor_affiliate_requests(...)`: access requests for the vendor's own
  products, filterable by status and product.
- `vendor_affiliate_stats(...)`: how each affiliate performed on the vendor's
  products, ordered by revenue.
- `vendor_invites(uuid)`: the vendor's invitations. The token and its hash are
  never returned.
- `revoke_affiliate_invite(uuid, uuid)`: revokes an invitation. The vendor who
  owns the product, a staff admin or a staff moderator may do it, and the action
  is written to `audit_log`.

Every function takes the actor as its first argument, is `SECURITY DEFINER` with
an empty `search_path`, and is executable by `service_role` only. An affiliate
function checks that the actor really is an active affiliate, and every query is
filtered by that actor's id; a vendor function checks the vendor profile and
joins the products to it, so one vendor can never see another vendor's
affiliates.

### Checking it worked

Run `supabase/verify/20261119000100_affiliate_read_models_verify.sql`. Every row
must show `passed = t`. It checks that the ten functions exist with their exact
signatures, that each one is `SECURITY DEFINER` with an empty `search_path`, that
the nine read models are `STABLE` and contain no write, that `anon` and
`authenticated` cannot execute any of them, that `service_role` can, and that the
search indexes the marketplace relies on still exist.

The behaviour (the maths, search, sorts, cursor pages, ownership isolation,
revoke permissions and index use with 100000 clicks) is covered by
`supabase/tests/affiliate_read_models_test.sh`, which needs a throwaway local
database.

### Rollback

The commented block at the end of the migration drops the ten functions and the
`app_migrations` row. Nothing else is touched: the audit rows written by
`revoke_affiliate_invite()` stay in `public.audit_log`, because they record a
decision a person really made.

## The policy acceptance function migration (20261121000100_policy_acceptance_fn)

Run it after the roles and onboarding migration (`20261113000100_roles_onboarding`) has been applied. It adds no new table: it exposes one `SECURITY DEFINER` function so onboarding actions can record individual policy acceptances alongside the legacy onboarding calls.

### What it creates

- `public.record_policy_acceptance(p_user uuid, p_policy text, p_version text, p_ip_hash text)`: inserts `(p_user, p_policy, p_version, p_ip_hash)` into `public.policy_acceptances` with `ON CONFLICT (user_id, policy, version) DO NOTHING`. When a new acceptance row is inserted, it writes a `policy.accepted` row to `public.audit_log` with `entity_type = 'policy_acceptance'`.

The function runs as `SECURITY DEFINER` with `SET search_path = ''` and is executable by `service_role` only (`PUBLIC`, `anon` and `authenticated` are revoked). Row level security remains enabled on `public.policy_acceptances`.

### Checking it worked

Run `supabase/verify/20261121000100_policy_acceptance_fn_verify.sql`. Every row must show `ok = t`. The behaviour (idempotent writes, single `policy.accepted` audit entry per new acceptance, distinct policy versions, `anon`/`authenticated` denial and the rollback block) is covered by `supabase/tests/policy_acceptance_fn_test.sh`.

### Rollback

The commented block at the end of the migration drops `public.record_policy_acceptance(uuid, text, text, text)` and removes the `20261121000100` row from `public.app_migrations`. Existing acceptance and audit rows stay in place.

## The account and vendor read models migration (20261121000200_account_vendor_read_models)

Run it after every earlier migration has been applied and every check in their
verify files is `t`. It adds no table and no column: it is seven read models for
the customer account screens and the merchant screens, plus the one write that
links a guest order to the account that has now confirmed its email.

### What it creates

- `claim_guest_orders(p_user uuid) -> int`: the only write here. It links the
  orders (and their file entitlements) that were bought with the account's email
  to the account, but only when `auth.users.email_confirmed_at` is set **and**
  the confirmed auth email equals the profile email. Otherwise it changes
  nothing and returns 0. The match is case-insensitive and only touches rows
  that have no buyer yet, so a second call is a no-op. When it does claim
  something it writes one `guest_orders.claimed` row to `public.audit_log`. The
  answer is the number of rows claimed (orders plus entitlements).
- `account_orders(uuid, int, jsonb)`: one page of the buyer's own purchases,
  newest first, with the product, its vendor and its cover image. Keyset
  pagination on `(created_at, id)`.
- `account_order_detail(uuid, uuid)`: one order the buyer owns: its items, its
  tax lines, the end of its refund window, its refund request (status and
  whether it was auto-approved) and its files. A file is described by its
  original name, its size, how many downloads were used and whether it passed
  the security scan. **No storage key is ever returned**: the only route to a
  URL is `claim_download()`, which counts the download and re-checks the scan.
- `vendor_overview(uuid, timestamptz, timestamptz)`: orders, gross, the vendor's
  net after fees and commissions, the platform fee, affiliate commission,
  refunds count and value, the refund rate in basis points, and the pending and
  available ledger balance.
- `vendor_daily_series(uuid, date, date)`: one row per Lagos day in the range,
  including days with no sale.
- `vendor_sales_list(uuid, text, int, jsonb)`: the vendor's orders, newest
  first, filterable by status, with gross, net and a "via affiliate" flag. No
  buyer name and no buyer email.
- `vendor_refund_requests(uuid, text, int, jsonb)`: the refund requests on the
  vendor's orders, filterable by status, with the reason, the amount and the
  decision.
- `vendor_top_products(uuid, date, date)`: the ten products that earned the
  most in the range, with their orders and their refunds.

Every function takes the actor as its first argument, is `SECURITY DEFINER` with
an empty `search_path`, and is executable by `service_role` only. An account
function filters on `buyer_user_id = the actor`, and a vendor function checks
that the actor has an active vendor profile and joins the items to it, so one
vendor can never see another vendor's sales and a vendor never sees who bought.

A range is a range of whole Lagos days, and a range longer than 366 days is
refused rather than silently shortened. A page cursor is opaque JSON that is
parsed and checked, never trusted.

### Checking it worked

Run `supabase/verify/20261121000200_account_vendor_read_models_verify.sql`.
Every row must show `passed = t`. It checks that the eight functions exist with
their exact signatures, that each one is `SECURITY DEFINER` with an empty
`search_path`, that the seven read models are `STABLE` and contain no write,
that `claim_guest_orders` is the one `VOLATILE` function and does write, that
`anon` and `authenticated` cannot execute any of them, that `service_role` can,
that row level security is on for every table they read, and that the account
read models never mention a storage key.

The behaviour (guest claiming in every direction, the exact maths including a
refunded order, zero days in the series, cursor pages without a gap or a repeat,
ownership isolation, and the rollback) is covered by
`supabase/tests/account_vendor_read_models_test.sh`, which needs a throwaway
local database.

### Rollback

The commented block at the end of the migration drops the eight functions and
the `app_migrations` row. The `buyer_user_id` values that
`claim_guest_orders()` filled in are **left in place**: undoing them would take a
buyer's own purchases away from their account. The audit rows it wrote stay in
`public.audit_log` for the same reason.

## The payout controls migration (20261123000100_payout_controls)

Run it after the payouts migration (20261122000100) and after every check in
the earlier verify files is `t`. It adds one table and six functions, all for
the payout screens. Every function is `SECURITY DEFINER`, has an empty
`search_path` and is executable by `service_role` only.

### What it creates

- `public.step_up_codes`: the emailed code that protects a bank change and a
  withdrawal. Only an HMAC of the code is stored. Row level security is on, no
  client has any privilege on it and there is no policy.
- `create_step_up_code(user, purpose, code_hash, expires_in_seconds)`: issues a
  code. At most one per 60 seconds and five per hour for each user and purpose;
  a refused call returns `{ ok: false, retry_after_seconds }` and stores
  nothing. Issuing a code voids every older unused code.
- `verify_step_up_code(user, purpose, code_hash)`: true only for the newest
  unused, unexpired code of that user and purpose. The code is single use, a
  wrong guess counts, and the fifth wrong guess voids it.
- `update_setting(actor, key, value)`: admin or finance only, for a fixed list
  of eleven keys, with the type and range checked in the database. The minimum
  fee may not exceed the cap and dual approval may not be below the auto approve
  amount. Every change writes `settings_history` (with the actor) and
  `audit_log` (before and after). Any other key is `setting_not_allowed`.
- `list_blackout_dates(from, to)`: the blackout days in a range, with reasons.
- `admin_withdrawal_queue(actor, tab, limit, cursor)`: the admin queue for one
  tab (`needs_approval`, `processing`, `paid`, `closed`), with the bank name, last
  four digits and account name, whether it is the user's first withdrawal, an
  unresolved risk flag, and the approvals so far. Admin or finance only. It never
  returns a recipient code or a reference.
- `get_payout_screen_data(user)`: the account in safe form, the auto payout
  value, balances, the next payout day, the blackout reason, the settings the
  screen explains and the last 20 withdrawals. It never returns a recipient code,
  a Paystack reference or an admin's private note.

All time decisions read `public.payout_now()`, so the test harness can place the
clock; production leaves the override unset.

### Checking it worked

Run `supabase/verify/20261123000100_payout_controls_verify.sql`. Every row must
show `ok = t`. The behaviour (the exact cooldown and attempt rules, expiry, the
whitelist and ranges, history and audit rows, privileges and the rollback) is
covered by `supabase/tests/payout_controls_test.sh`, which needs a throwaway
local database.

### Rollback

The commented block at the end of the migration drops the table, the six
functions and the `app_migrations` row. Setting changes already made stay: they
are rows in `settings`, `settings_history` and `audit_log`.

## The link cover migration (20261202000100_affiliate_link_stats_cover)

One key on one function. `public.affiliate_link_stats` is what the My links screen
reads, and its items now carry `cover_public_id` so a row can draw the product's
cover as a 56px thumbnail. Nothing else about it changes: the same filters, the
same ordering, the same keyset cursor, the same limit cap, the same words it
raises, and the same privileges (revoked from `public`, `anon` and `authenticated`,
granted to `service_role`).

It is a migration rather than an application change because a function's returned
JSON shape is fixed by its body, and there is no view or column to alter.

### Run it

Run `supabase/migrations/20261202000100_affiliate_link_stats_cover.sql` in the SQL
Editor. It is safe to run twice: the body is a `CREATE OR REPLACE`, the privileges
are restated, and the `app_migrations` row is inserted `ON CONFLICT DO NOTHING`.

### How to check it worked

Run `supabase/verify/20261202000100_affiliate_link_stats_cover_verify.sql`. Every
row must show `ok = t`. The behaviour (the ten old keys with identical values, the
new key, the cover image chosen over the product's other images, null when there
is none, the keyset walk, the guards, the privileges and the rollback) is covered
by `supabase/tests/affiliate_link_stats_cover_test.sh`, which needs a throwaway
local database.

### Rollback

The commented block at the end of the migration restores the previous body exactly,
which returns the ten keys it returned before and no `cover_public_id`, then
removes the `app_migrations` row.

## The search migration (20261206000200_search)

### Why it is a migration

The command palette asks the database for the caller's own records. Each source is
a SQL function, and a function's permission checks live in its body: they cannot be
expressed as a column, a view or an RLS policy that would cover eleven different
tables and four different notions of "mine". So the functions are a migration.

### What it creates

1. `public.search_query(text)`, the one normaliser: trimmed, whitespace collapsed,
   cut to 64 characters, null when nothing is left.
2. `public.search_holds_role(uuid, app_role[])`, the one role check.
3. Eleven source functions, each taking the caller's id and returning at most five
   rows of `{id, title, subtitle}`: marketplace products (which re-uses
   `public.affiliate_marketplace` rather than copying it), the affiliate's own
   links, the vendor's products, sales and affiliates, the person's own purchases,
   and the staff sources for people, orders, withdrawals, products in review and
   disputes.
4. An `app_migrations` row.

Every function is `SECURITY DEFINER`, `SET search_path = ''`, revoked from `public`,
`anon` and `authenticated`, and granted to `service_role` only. The admin people
search masks an address to `•••@domain` inside SQL, so a whole address never leaves
the database.

There are no new indexes: every function filters by ownership first, and those
columns are already indexed. The fuzzy comparison is an explicit
`word_similarity(...) >= 0.45` rather than the `%` operator, which reads its
threshold from a session setting.

### Run it

Run `supabase/migrations/20261206000200_search.sql` in the SQL Editor, after
`20261206000100_notifications.sql`. It is safe to run twice: every function is a
`CREATE OR REPLACE`, the privileges are restated, and the `app_migrations` row is
inserted `ON CONFLICT DO NOTHING`.

### How to check it worked

Run `supabase/verify/20261206000200_search_verify.sql`. Every row must show `ok = t`.
The behaviour (role scoping, ownership, literal wildcards, ordering, the five-row
cap, address masking, privileges and the rollback) is covered by
`supabase/tests/search_test.sh`, which needs a throwaway local database.

### Rollback

The commented block at the end of the migration drops the thirteen functions and
removes the `app_migrations` row. Nothing else in the database refers to them: the
palette is the only caller.

## Never run SQL on production first

Run every migration on **staging** and confirm every verification check is `t`
before anyone runs it on production. If staging shows an error or a failing check,
production must not be touched.

## File naming

Migration files are named by date and time, so they run in order:
`YYYYMMDDHHMMSS_description.sql`. Each migration has a matching check file in
`supabase/verify/` with the same timestamp and a `_verify.sql` suffix. Never rename
or reorder a migration that has already been applied somewhere.
