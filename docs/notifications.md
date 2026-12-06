# Notifications

The notification centre: the bell in the topbar, the page at `/notifications`, and
the catalogue that decides what can be said, to whom, and whether a person may
turn it off.

This document is the operator's view. The rules the code enforces are in the
modules it names, and the tests are beside them.

---

## 1. The catalogue is the source of truth

`lib/notifications/catalog.ts` defines every notification this product can send,
once. Each entry carries:

| Field | What it decides |
| --- | --- |
| `kind` | The stable name, `vendor.sale`. Stored, never shown. |
| `group` | The heading on the preferences screen: Vendor, Affiliate, Customer, Staff. |
| `label`, `description` | The row's name and one line of explanation on the preferences screen. |
| `audience` | The roles that may receive it. A person is offered the union of their roles. |
| `app`, `path(payload)` | The host and the relative path the row links to. |
| `icon`, `tint` | A string key and a tint pair. Resolved on the client; a component never crosses the boundary. |
| `channels` | `in_app` and `email` at launch. No push, no SMS. |
| `canDisable` | False for money and security. |
| `build(payload)` | A pure function returning `{ title, body }`. |

Three rules are tested in `lib/notifications/catalog.test.ts`:

1. Every kind has an audience, a title, a body, an icon, a tint, a target and a
   channel, and every builder passes `lib/email/copy-gate.ts`: no em dash, no
   emoji, no shouting, a title under 120 characters and a body under 240.
2. No body contains an email address, a token, or a link. Bodies carry an order
   number, an amount and a product title, and nothing else.
3. Money and security kinds cannot be switched off, and every locked kind carries
   the sentence the preferences screen shows beside it.

**Adding a kind** means adding a payload type, an entry, and a producer that calls
`notify()` or one of the named helpers in `lib/notifications/events.ts`. Nothing
else: the icon map, the preferences list, the database's allow list and the tests
all read the catalogue.

---

## 2. Which events are wired

Every producer writes its notification **after** the primary operation, never
inside a money transaction, and never in a way that can fail or delay it. The
guarantee is structural: `deliverNotification` catches everything and answers a
boolean, and each helper in `events.ts` wraps its call in a `safe()` that logs one
warning and moves on.

| Kind | Written from |
| --- | --- |
| `vendor.sale` | `lib/jobs/order-email.ts` (`runOrderPaidJob`, after the three emails) |
| `customer.receipt_ready` | same place |
| `affiliate.commission_pending` | same place |
| `vendor.product_approved`, `vendor.product_rejected` | `lib/catalog/actions/admin.ts` (`decide`, after `product_transition`) |
| `staff.product_review` | `lib/catalog/actions/vendor.ts` (`transitionProductAction`, action `submit`) |
| `vendor.refund_requested` | `lib/commerce/actions.ts` (`requestRefundAction`) |
| `vendor.refund_decided`, `customer.refund_decided` | `lib/commerce/actions.ts` (`decideRefundAction`) |
| `vendor.affiliate_access_requested` | `lib/affiliate/actions.ts` (`requestAccessAction`) |
| `affiliate.access_approved`, `affiliate.access_declined` | `lib/affiliate/actions.ts` (`decideAccessAction`) |
| `vendor.file_scan_failed` | `app/api/internal/scan-result/route.ts`, after the verdict is stored and the quarantine queued |
| `affiliate.withdrawal_requested`, `staff.withdrawal_pending` | `lib/payouts/actions.ts` (`requestWithdrawalAction`) |
| `affiliate.withdrawal_approved`, `affiliate.withdrawal_rejected` | `lib/payouts/actions.ts` (`approveWithdrawalAction`, `rejectWithdrawalAction`) |
| `affiliate.withdrawal_paid`, `_failed`, `_reversed`, `_rejected` | `lib/jobs/withdrawal-notice.ts`, after the notice email is claimed and sent |
| `staff.dispute_opened`, `staff.dispute_due` | `lib/admin/dispute-deadlines.ts`, in the hourly loop, one per dispute per state per person |
| `staff.reconciliation_mismatch` | `lib/admin/cron.ts` (`runReconcileCron`), when the run recorded mismatches |
| `staff.vat_reminder` | `lib/admin/cron.ts` (`runVatReminderCron`), when the reminder emails went out |

**Wired with no source yet.** Two kinds are in the catalogue and have no producer,
because the product does not yet emit the event:

| Kind | What is missing |
| --- | --- |
| `affiliate.commission_available` | Nothing ends the commission hold. `commission_pending` is written when the order is paid; the hold release is not a job yet, so there is no moment to notify at. |
| `customer.support_reply` | Support replies are sent by email from the support screens; there is no stored reply thread to notify from. |

Both are offered on the preferences screen, because a person's switches should
describe the whole product rather than today's wiring. A kind that never fires is
a gap in the producer, not a lie to the user: the copy says what the kind is for,
and the day the producer lands the switch already exists.

---

## 3. Idempotency

Every event passes a `dedupeKey`, and the table has a partial unique index on
`(user_id, dedupe_key)` where the key is not null. A webhook delivered twice, a job
retried, a double click: the second write is a no-op and the function answers
`null`.

The keys are built inside `events.ts`, not at the call sites, so "one notification
per event per person" is a property of the event's name:

```
order_paid:<order>:vendor | :buyer | :affiliate
product_decision:<product>:<approved|rejected>
access_requested:<product>:<affiliate>
access_decided:<product>:<affiliate>:<decision>
refund_requested:<request>:vendor
refund_decided:<request>:vendor | :buyer
file_scan:<file>:<verdict>
withdrawal_requested:<withdrawal>:affiliate | :<staff user>
withdrawal_decided:<withdrawal>:<decision>
withdrawal_notice:<withdrawal>:<status>
dispute:<dispute>:<state>:<user>
reconciliation:<day>:<user>
vat:<period>:<state>:<user>
product_review:<product>:<user>
```

---

## 4. Privacy

* A notification body carries an order number, an amount and a product title. It
  never carries an email address, a token, a code, or a link containing one.
* The failure log line is `notification_write_failed` with the kind and a short
  reason. No address, no order number, no body. The same rule covers the producer
  warnings (`notification_event_failed`).
* The table has row level security on with no policy: nothing reads it from a
  browser. The only doors are the functions, which run as the definer and are
  executable by `service_role` alone.
* The actor always comes from the session. No action accepts a user id, and the
  list, count, summary and mark-read functions all filter by the actor they are
  given.

---

## 5. The bell

`components/notifications/bell.tsx`, mounted in the topbar on every host, after
the search trigger and before the account menu.

* A 44px ghost button with the Phosphor bell. The badge is a number, capped at
  `99+`, hidden from a screen reader because the button's name already says
  "Notifications, 3 unread". The count is never carried by colour alone.
* The panel is a Radix Popover: 380px on a desktop, the width of the phone under
  the topbar at 390px. All and Unread tabs, rows grouped Today and Earlier, one
  tinted icon disc per row, a relative time with the Lagos time in its `title`.
* The list is fetched when the panel opens. The summary (a count and the three
  newest rows) is fetched on mount, on `visibilitychange` and on `online`, then
  every 60 seconds **while the tab is visible and the browser is online**, backing
  off to two, four and five minutes after failures. The rules are pure and live in
  `lib/notifications/polling.ts`.
* Marking read moves the badge from the action's answer, with no reload.
* Escape closes and focus returns to the bell through
  `lib/a11y/focus-return.ts`. The arrow keys move between rows and wrap.
* A new arrival is announced once in a polite live region.

The full page is `components/notifications/notifications-screen.tsx`, rendered at
`/notifications` on all four hosts by a thin page in each host directory. It is
reached from the bell and from the account menu, not from the sidebar: it is not a
place you work, it is a place you check.

---

## 6. Preferences

One row per person per kind, written only when a switch changes. An absent row
means "as the catalogue says": in-app on, email on.

`set_notification_preference` refuses to disable a mandatory kind, and the action
refuses first, so the refusal is a sentence rather than a database error. The
catalogue's list of mandatory kinds is passed from the application and enforced
again in SQL: a client cannot widen it, and a kind the catalogue does not lock
cannot be locked by the database either.

---

## 7. The database

| File | What it is |
| --- | --- |
| `supabase/migrations/20261206000100_notifications.sql` | The tables, the indexes, the seven functions, the privileges and the `app_migrations` row. |
| `supabase/verify/20261206000100_notifications_verify.sql` | One query, one row per thing that must be true. |
| `supabase/tests/notifications_test.sh` | The harness: 61 assertions against a throwaway database. |

Run the migration in the Supabase SQL editor, then the verify file, then (locally)
the harness:

```bash
supabase/tests/notifications_test.sh
```

The harness builds a throwaway cluster, applies every migration in order, runs the
verify file, applies this migration a second time to prove it is safe to repeat,
and then checks privileges, RLS, idempotency, ownership, the `href` CHECK,
mandatory kinds, pagination, prune and the commented rollback.

**Prune.** `public.prune_notifications(90, 180)` deletes read rows past 90 days and
any row past 180, with both windows clamped. It runs weekly from the
`notifications-prune` cron job; see `docs/cron.md`.
