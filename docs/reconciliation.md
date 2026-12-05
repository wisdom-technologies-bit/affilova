# Reconciliation

Two questions, once a day, and nothing is fixed automatically.

1. **Does Paystack hold what our ledger says it holds?** One number against one
   number. This is the original `reconcile-daily` comparison and it is unchanged.
2. **Do the individual payments agree?** Every successful Paystack transaction for
   the previous Lagos day, against our paid orders, reference by reference. This is
   new in `20261204000200_reconciliation_items`.

A mismatch is a question for a person. Reconciliation **flags**: it never posts,
edits or deletes a ledger entry, an order or a refund. The Postgres harness proves
that by comparing the ledger before and after a run.

## What runs when

`POST /api/cron/reconcile-daily`, once a day at 02:00 Lagos (see `docs/cron.md`):

1. `GET /balance` on Paystack → the NGN balance.
2. `record_daily_reconciliation(...)` computes the ledger's `paystack_balance`
   balance, stores the difference, the Lagos day, the two counts, and every item.
3. For the **previous Lagos day** (00:00 to 24:00 in Africa/Lagos):
   - `GET /transaction?status=success&perPage=50&page=n&from=…&to=…` — paginated,
     with a hard cap of 20 pages per read.
   - our paid orders for that day, and the refunds we recorded that day.
   - `classifyDay` compares them (`lib/admin/reconcile-transactions.ts`).
4. If the balance difference is not zero, or anything from the day is still open,
   one alert email goes to the active finance and admin accounts.

**An outage fails the run.** If the balance or the transaction list cannot be
read, no run row is written (there is nothing honest to store), the heartbeat
records `error` with the reason, and the endpoint answers `500` so the scheduler
tries again. A mismatch never fails the run: that would only store the same row
again on the retry.

**Running twice in one day is safe.** The run row is found or created once per
`run_date` under an advisory lock, and each item is upserted on
`(run_date, kind, reference)`. A second run corrects the numbers on the same rows.
An item a person already resolved keeps its status, its note and who resolved it:
a rerun never reopens a question somebody answered.

## How to read each mismatch

| Kind | What it means | What to do |
| --- | --- | --- |
| `paid_at_paystack_not_here` | Paystack took the money and we have no paid order for that reference (or ours is still pending/expired). Older than 30 minutes, so `reconcile-pending` has had its chance. | Look the reference up in the Paystack dashboard. If the buyer paid, the order is stuck: the webhook was lost and verification failed. Post it with the normal paid-order path, then resolve the item with what you did. |
| `paid_here_absent_at_paystack` | We say the order is paid; Paystack lists no successful payment for the day. | Usually a reference typed into the database, or a test order. Check the transaction in the dashboard. If it does not exist, the order is the problem, not Paystack. |
| `amount_differs` | Both sides have the reference and the amounts disagree. | Compare the order total with the transaction amount. A price changed between initialize and payment, or a partial payment was accepted. Do not edit either side without a decision; resolve the item with the reason. |
| `currency_differs` | Both sides have the reference and the currencies disagree. | This should be impossible while `orders.currency` is checked to `NGN`. Treat it as a data bug and escalate. |
| `duplicate_reference` | Paystack lists the reference more than once for the day. | The buyer may have been charged twice. Check both transactions; a refund is a separate, deliberate action. |
| `refund_not_at_paystack` | We recorded a refund, keyed by the reference we sent, and Paystack does not list it. | The refund may have failed at the provider. Check `refund_requests.status` and the dashboard before retrying anything. |
| `settlement_total` | The day's settled total does not match what our records expect. **Not produced yet** (see below). | — |

Every item is closed by a person with a note of at least five characters. The note
is required because "resolved" without a reason makes the next person redo the
work. Resolving writes an audit row (`reconciliation.item_resolved`).

## The screen

`/transactions?tab=reconciliation`:

- **The latest run card** — the Lagos day, the balance difference as a chip with
  words, how many transactions were checked and how many mismatches were found.
- **The run history** — the last 30 runs as a table: day, difference, checked,
  mismatches. *(The brief asked for this as a chart with a "View as table"
  alternative. Only the table is built: `components/ui/chart.tsx` already carries
  the project's known type errors and adding a chart against it was out of reach
  in this pass. The table is the honest half of that pair, not a placeholder.)*
- **The items table** — filters for open, resolved and each kind; the reference
  links to the order when we have one; a detail dialog; and "Mark as resolved"
  with a required note.

Empty, loading and error states follow the rest of the finance screens, and the
layout stacks at 390px.

## Roles

`reconciliation:read` for admin and finance, checked in the page, in the action
and inside every database function. Support and moderator cannot read a run or an
item, and `anon`/`authenticated` cannot execute any of the functions.

## Paystack pages used

- <https://paystack.com/docs/api/transaction/> — **List Transactions**
  (`perPage`, `page`, `status` = `failed` | `success` | `abandoned`, `from`, `to`,
  `settlement`, `amount`), the transaction object (`id`, `status`, `reference`,
  `amount`, `currency`, `paid_at`, `created_at`), and the note on
  `/transaction/export` that page-based requests return `meta.pageCount`
- <https://paystack.com/docs/api/settlement/> — **List Settlements**
  (`perPage`, `page`, `status` = `pending` | `success` | `failed`, `from`, `to`)
  and the settlement object (`total_amount` = settled, `total_fees`,
  `total_processed`, `settlement_date`, `status`); List Settlement Transactions
- <https://paystack.com/docs/api/refund/> — **List Refunds** (`reference`, `from`,
  `to`, `perPage`, `page`) and the refund object (`reference`, `amount`,
  `status`, `transaction`)
- <https://paystack.com/docs/payments/verify-payments/> — the documented
  transaction statuses (`abandoned`, `failed`, `ongoing`, `pending`, `processing`,
  `queued`, `reversed`, `success`)

## UNVERIFIED

- **Settlements are not compared yet.** The endpoints are verified (above) and the
  client reads them (`listDaySettlements`), but the comparison itself is not
  produced: the documentation does not say which day's payments a settlement
  covers (`settlement_date` is when it was settled, not when the money was taken),
  so "the day's settled total" has no definition the docs support. The classifier
  accepts a `settlement_total` item and the database accepts the kind, so the
  comparison can be switched on once the mapping is known. Marked here rather than
  guessed at.
- **`meta.pageCount` on List Transactions.** The List Transactions sample shows
  `meta.next` / `meta.previous` / `meta.perPage`; `pageCount` is documented on the
  export page as what page-based requests return. The reader stops on a short page
  as well, so it does not depend on `pageCount` being present.
- **The refund comparison's window.** A refund is matched by the reference we sent
  and is looked for among the refunds *created* on that Lagos day. A refund
  recorded today and processed by Paystack tomorrow will show as
  `refund_not_at_paystack` for one day. That is a false positive the docs do not
  let us rule out, and the item says exactly that.
- **Which day a settlement covers**, as above.
