# Disputes

A chargeback is money leaving after it arrived. Paystack tells us one was filed,
tells us its evidence deadline, and later tells us what the bank decided. None of
that moves anything here: the money moves only when a person decides, and this
page describes the queue that gets that person to the decision in time.

## What exists

| Piece | Where | What it does |
| --- | --- | --- |
| `public.order_disputes` | `20261116000200_commerce_core` + `20261204000100_dispute_deadlines_evidence` | one row per dispute: opened, outcome, the provider's resolution, the evidence deadline, the evidence state |
| `public.resolve_dispute(uuid, text)` | `20261116000200_commerce_core` | **the only function that moves money for a dispute.** Not changed by any later migration |
| `public.open_dispute(text, text)` | `20261116000200_commerce_core` | freezes the order and revokes the downloads. Not changed |
| `public.record_dispute_deadline(text, bigint, timestamptz)` | `20261204000100` | stores Paystack's dispute id and `dueAt` on the open dispute |
| `public.dispute_evidence` | `20261204000100` + `20261205000100` | the items a person collected: a note, a file, a saved summary, with the file's scan state |
| `public.dispute_evidence_scan_events` | `20261205000100` | one row per scanner answer about a file, append-only, unique per scan id |
| `charge.dispute.create` / `.resolve` | `app/api/paystack/webhook/route.ts` | record the dispute and the provider's outcome. They never act on it |
| The queue and the detail | `/transactions?tab=disputes`, `/transactions/disputes/<id>` | what a person reads and presses |
| `dispute-deadlines` | `lib/admin/dispute-deadlines.ts`, `POST /api/cron/dispute-deadlines` | the hourly warning email |

## What runs when

1. **Paystack files a dispute.** `charge.dispute.create` arrives. `open_dispute`
   freezes the order (`disputed`), revokes the downloads and writes an audit row.
   The handler then calls `record_dispute_deadline` with the payload's `id` and
   `dueAt`. An event with no `dueAt` still works: the deadline stays empty and the
   queue says "No deadline set".
2. **The hourly job.** `dispute-deadlines` reads the open disputes whose evidence
   is not submitted and that have a deadline, decides each one's state with
   `lib/disputes/deadline.ts`, and sends **one email per dispute per state** to
   the active finance and admin accounts. The claim is a row in `public.email_log`
   keyed `dispute_deadline:<dispute id>:<state>:<recipient hash>`, so a run that
   fires twice, or a retry after a restart, sends one email and not two.
3. **A person collects evidence** on the detail page: a note, the generated
   summary, or a file they upload and the scanner clears.
4. **A person sends it.** Either the action calls Paystack's Add Evidence
   endpoint and records `submitted` only after Paystack confirms, or the person
   sends it on the Paystack dashboard and presses "I sent it on the Paystack
   dashboard", which records the same state and an audit row.
5. **Paystack decides.** `charge.dispute.resolve` stores
   `provider_resolution` (`merchant-accepted` or `declined`) and sets
   `needs_decision`. It changes no order, no entitlement and no ledger row.
6. **A person decides.** `resolve_dispute` posts the reversal (`lost`) or restores
   access (`won`). That is the only money movement in this whole flow.

## The deadline states

`lib/disputes/deadline.ts` is the single definition, and it is pure:

| State | When | Chip |
| --- | --- | --- |
| `no_deadline` | no `due_at` | "No deadline set" |
| `overdue` | `due_at <= now` | "Overdue by 1 day" (danger) |
| `due_soon` | less than 48 hours left | "Due in 2 days" (warning) |
| `open` | 48 hours or more left | "Due in 3 days" (neutral) |

Everything is computed in UTC; every date is displayed in Lagos time (UTC+1 all
year). At exactly 48 hours the state is `open`; one second inside it is
`due_soon`. At the deadline itself it is `overdue`.

## The queue

`/transactions?tab=disputes` is ordered by the deadline, because that is the only
thing that expires: the most overdue first (an earlier `due_at` sorts first), then
the soonest, then the disputes with no deadline. The keyset cursor is
`(due_at, id)`, so paging never skips a row and never repeats one.

Four filters, each with a count in words above the list:

- **Needs a decision** — open and flagged by the provider's outcome.
- **Evidence due soon** — open, evidence not submitted, due within 48 hours.
- **Overdue** — open, evidence not submitted, deadline passed.
- **All** — everything, decided disputes included.

Each row carries the order number (linking to the order), the amount in tabular
numerals, the opened date, the deadline chip, the evidence chip, the provider's
outcome if there is one, and "Needs your decision" when there is.

## The detail page

`/transactions/disputes/<id>`: the header, a vertical timeline with real Lagos
times (opened, due, each item added, submitted, provider outcome, decision), the
evidence panel, the generated summary with Copy and Download, the provider's
outcome in its own block (labelled as evidence, not a decision), and the decision
panel. Loading and error states are `loading.tsx` and `error.tsx` beside the page;
at 390px the cards stack and every action is full width.

## The evidence summary

`lib/disputes/evidence-summary.ts` builds plain text from an allow-list of facts
the system already holds:

- order number, amount, currency, when it was paid
- product title and type (the category name)
- delivery: when access was created, how many downloads, the first and the last
- refunds on the order, and how much went back
- the refund policy version the buyer accepted, when one is recorded
- the dispute's opened time and deadline

No IP address, no device data, no card detail, no buyer address. The buyer's email
appears only for admin and finance on the screen, and it is left out of the copied
summary unless a person ticks "Include the buyer's email address".

**The refund policy version is only as good as `public.policy_acceptances`.** If a
buyer never accepted a `refund_policy` version, the summary says "not recorded"
rather than guessing.

## Sending to Paystack

The Add Evidence endpoint is documented and was verified against
`https://paystack.com/docs/api/dispute/`:

```
POST /dispute/:id/evidence
  customer_email, customer_name, customer_phone, service_details,
  delivery_address (optional), delivery_date (optional)
```

The action `sendDisputeEvidenceAction` sends `customer_email` from the order,
`customer_name` from the order's buyer name, `customer_phone` typed by the person
(the platform does not store a phone number), and the generated summary as
`service_details`.

Two things are deliberate:

- **It is one submission per dispute.** The action refuses when the evidence is
  already `submitted`, and the state function refuses a second submission. A
  second press does nothing and says so.
- **The evidence is recorded as sent only after Paystack confirms.** If the call
  times out, nothing is recorded and the message says to check the dashboard
  first. A POST is retried only on a rate limit or a server error, where Paystack
  has told us it did not process the request.

`GET /dispute/:id` is also implemented (`fetchDispute`) and returns `dueAt`,
`resolution`, `refund_amount` and the transaction reference.

## Roles

| Role | Queue | Detail | Add evidence | Decide |
| --- | --- | --- | --- | --- |
| admin | yes | yes | yes | yes (`disputes:manage`) |
| finance | yes | yes | yes | yes |
| support | no | no | no | no |
| moderator | no | no | no | no |
| anyone else | no | no | no | no |

Checked three times: the page, the action (`disputes:manage` plus the second
factor), and every database function (`staff_has_any_role`). The functions are
granted to `service_role` only; `anon` and `authenticated` cannot execute them.

## File evidence, end to end

The caps (ten items and 25 MB per dispute, 10 MB per file), the allowed types
(`pdf`, `png`, `jpg`, `webp`, `txt`) and the scan-state gate were in place before
this pass; the upload, the scan, the download and the removal are what this pass
adds. Nothing here moves money. A file is an attachment for a person to read and
to re-upload by hand on the Paystack dashboard.

### The scanning contract change, written before the code

`get_file_scan_info`, `request_file_scan`, `mark_file_scanning`,
`record_scan_result` and `list_files_due_for_scan` were written for one table,
`public.product_files`. Dispute evidence is a second kind of object that needs the
same state machine, so those five functions now resolve an object id across both
tables. That is the whole change. It is a generalisation, not a redesign:

| Question | Answer |
| --- | --- |
| Does the wire contract with the scanner change? | No. The request and the callback are unchanged (`docs/scanning-contract.md`), and `fileId` is the object's id in whichever table holds it. |
| How is the kind decided? | By the id: the functions look in `public.product_files` first, then in `public.dispute_evidence`. Both are uuid primary keys, and the function reports which one it found, so nothing has to guess. |
| Is product-file behaviour unchanged? | Yes, and it is proven rather than asserted: the same states, the same product pause on an infected or rejected verdict, the same vendor strike count and suspension, the same weekly rescan, and the same `file_scan_events` idempotency ledger. `supabase/tests/dispute_evidence_scanning_test.sh` runs the product-file paths as well as the evidence ones. |
| Where do evidence scan results live? | `public.dispute_evidence_scan_events`, the same shape as `file_scan_events`, keyed by `scan_id`. `file_scan_events` keeps its foreign key to `product_files`, so nothing about it changes. |
| What side effects does an infected evidence file have? | The row becomes `infected`, the object is copied to `quarantine/` and deleted from the live key by the same `quarantine_file` job, and the file can never be downloaded. No product is paused and no vendor is suspended: a dispute is not a product. |
| Is evidence rescanned weekly? | No. Product files are rescanned because a live product keeps selling; a dispute's evidence is a record of one moment. Evidence is scanned on upload and again only if a person asks. |

The migration that carries it is
`supabase/migrations/20261205000100_dispute_evidence_scanning.sql`.

### The upload

1. **Start.** `startEvidenceUploadAction` checks `disputes:manage` (admin and
   finance), the second factor, and the rate limit. It validates the name and the
   size against the same allow-list the database enforces, then reserves the item
   with `add_dispute_evidence`, which counts under a row lock on the dispute: the
   tenth item and the 25th megabyte are refused **before** a byte is uploaded,
   with a sentence saying which cap was reached.
2. **Upload.** The browser `PUT`s the file straight to the private bucket with a
   signed URL from the same helper and the same 900-second expiry the product
   upload uses (`R2Storage.presignPutUrl`). The key is
   `disputes/<dispute id>/<evidence id>/<sanitized name>`, so one dispute's objects
   are all under one prefix.
3. **Confirm.** `confirmEvidenceUploadAction` asks storage for the object's real
   size (`headObject`), refuses a size that does not match what was reserved,
   then reads the first 4 KB (`readObjectHead`) and checks the bytes themselves
   against the declared type: `%PDF-`, the PNG signature, `FF D8 FF`, `RIFF` +
   `WEBP`, or text that is valid UTF-8 with no control characters. A file whose
   content does not match its declared type is deleted from the bucket and the
   reservation is purged; the extension and the browser's own `File.type` are
   never trusted. Only then does `confirm_dispute_evidence_upload` mark the row
   `uploaded`, and the `scan_file` job is enqueued.

A reservation that is never confirmed is a `pending` row: it is not listed as an
item, it does not count as evidence, and the daily storage sweep deletes its
object and the row after 24 hours.

### The scan

The file shows **Scanning** from the moment it is confirmed and cannot be
downloaded or sent until the verdict is `clean`. The states a person sees, from
`lib/disputes/evidence-scan.ts`:

| State | Words | Can download | Can remove |
| --- | --- | --- | --- |
| `pending` | "Uploading" | no | yes |
| `queued`, `scanning`, `not_scanned` | "Scanning" | no | yes |
| `clean` | "Scanned and clean" | yes | yes |
| `infected` | "Infected: do not send" | no | yes |
| `error` | "The scan failed" | no | yes |
| stalled (queued or scanning for over 15 minutes) | "Scan did not finish" | no | yes, and Retry |
| any of the above on a submitted dispute | as above | as above | no: what was sent is a record |

A stalled scan offers **Retry**, which calls `retry_dispute_evidence_scan` (it
resets the attempt budget and the scan state) and enqueues the job again. The
timeout is computed on the screen from `scan_requested_at`, so a page that is open
when the sweep dies still tells the truth without a second server round trip.

### The download

`downloadEvidenceAction` is a server action, not a URL: it checks the role again
(admin and finance only; support, moderator and an anonymous caller are refused
before anything else happens), checks the item is `clean` and belongs to an open
or submitted dispute, writes an audit row (`dispute_evidence.downloaded`, with the
order number, the evidence id and the actor), and only then asks storage for a
signed GET link that expires in 60 seconds. No permanent URL exists anywhere: the
row holds the storage key, which is not a credential by itself and never leaves
the server.

**Download all as a list** produces a `.txt` file of names, sizes and scan states,
so a person can work through the list while attaching files by hand. It contains
no link and no buyer detail.

### The removal

Removal is behind a dialog that names the item, returns focus to the button that
opened it, and says what is kept. `remove_dispute_evidence` deletes the row and
writes `dispute.evidence_removed`; the action then deletes the object through the
same storage path the cleanup sweep and the quarantine job use
(`R2Storage.deleteObject`). An object that cannot be deleted is logged and the row
is already gone, which is the safe order: a row pointing at a missing object is
worse than an orphaned object under a dispute prefix.

### Paystack

Paystack's Add Evidence endpoint takes text fields, not files, and its
Get Upload URL flow is documented but unverified here (see UNVERIFIED below). The
detail page therefore says one plain sentence: **the files are kept here for the
team and attached by hand on the Paystack dashboard.** No screen claims a file
was sent to Paystack.

## Paystack pages used

- <https://paystack.com/docs/api/dispute/> — List Disputes, Fetch Dispute, List
  Transaction Disputes, Update Dispute, **Add Evidence**, Get Upload URL, Resolve
  a Dispute, Export Disputes; the dispute object fields including `dueAt`,
  `status` (`awaiting-merchant-feedback`, `awaiting-bank-feedback`, `pending`,
  `resolved`, `archived`), `resolution` (`merchant-accepted` | `declined`),
  `refund_amount`, `evidence`, `attachments`
- <https://paystack.com/docs/payments/manage-disputes/> — the dispute flow and the
  three webhook events (already used by the webhook route)
- <https://paystack.com/docs/api/webhook-events/> — the event log

## UNVERIFIED

- **`dueAt` in the webhook payload.** The API documentation shows `dueAt` on the
  dispute object and the webhook carries the dispute object, but no documentation
  page shows a `charge.dispute.create` payload containing `dueAt`. The handler
  reads it when present and works without it.
- **What `dueAt` measures.** The documentation does not say whether it is the
  merchant's evidence deadline or the bank's response window. The product treats
  it as the evidence deadline, which is the conservative reading.
- **The Get Upload URL flow** (`GET /dispute/:id/upload_url` → `PUT` the file →
  `uploaded_filename` on Update or Resolve) is documented but not implemented: it
  needs the scanner first, for the reason above.
- **`delivery_date`** is documented as `YYYY-MM-DD`; it is not sent, because the
  delivery here is a download, not a shipment, and inventing a date would be
  worse than omitting an optional field.
