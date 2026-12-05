# Email copy

Every word Affilova sends by email, in one place, so the wording can be read and
approved without opening thirteen templates.

**How to read this.** Each section is one message: when it is sent, who receives
it, and then the subject, preheader, kicker, headline, body and button exactly as
they appear in the email. A sentence that states a policy is marked **policy**,
with the constant it comes from. Numbers are never typed into a template: they
come from `lib/site-config.ts`, from the order itself, or from the record the
screen already shows.

**The voice.** Short sentences, specific nouns, the real facts. A receipt says
what was paid and how to get the file. A payout notice says what happened to the
money and where it is now. Nothing is congratulated, nothing is "exciting", and
no message has a signed first name: the sender is Affilova, and the person who
wrote it is not pretending to be your friend.

**The rules that are checked, not just written down.** `lib/email/copy-gate.ts`
refuses, for every template:

- a subject over 60 characters, or a preheader over 90;
- an em dash, an exclamation mark in a subject, or an emoji anywhere;
- a word in capitals, except acronyms on an allowlist (VAT, NGN, PDF, AFV …) and
  the words of the registered company name;
- these phrases: buckle up, dive in, dive into, delve, game-changer, unleash, get
  ready, without further ado, you won't believe, must-see, hold on to your, brace
  yourself, stay tuned, we're excited, we are thrilled, exciting news, great news,
  unlock, empower, elevate, seamless, supercharge, journey, "Hi there", "Dear
  valued", "please be advised", "kindly", "do not hesitate".

`emails/templates.test.ts` runs that gate over the subject, the preheader, the
visible text and the plain-text part of every message, with its sample props and
with hostile ones. `emails/copy-doc.test.ts` fails if a subject, preheader,
kicker or headline in this document drifts from the template.

---

## Purchase receipt

**When** a payment settles. **To** the buyer.

| | |
| --- | --- |
| Subject | `Your download is ready: {product title}` |
| Preheader | `Order {order number} is paid. The link opens your files.` |
| Kicker | `Receipt` |
| Headline | `Your download is ready` |
| Button | `Open your downloads` |

**Body**

- Note: "Your file is ready. The link below opens it, and it keeps working for as
  long as the order stands."
- The product: its title, and "Paid ₦25,000".
- The receipt: "Order AFV-2026-000142", "Paid on 18 Nov 2026, 11:00 (West Africa
  Time)", "Total paid ₦25,000".
- **Policy**: "Requests are accepted within {refundWindowHours} hours of
  purchase. The download page has the request form while the window is open."
  The hours come from the order line (`refund_window_hours`), which the catalogue
  never lets below `MIN_REFUND_WINDOW_HOURS` in `lib/site-config.ts`.
- "Keep this email. It is the fastest way back to your files, and the link stops
  working when the order is refunded."

---

## Vendor sale notice

**When** a product sells. **To** the vendor whose product it was.

| | |
| --- | --- |
| Subject | `A sale just landed: {product title}` |
| Preheader | `{₦vendor share} is yours. It can be withdrawn on {date}.` |
| Kicker | `Sale` |
| Headline | `A sale just landed` |
| Link | `Open your sales →` (the merchant host's home) |

**Body**

- Note: "Your share is held until {date} (West Africa Time). After that it can be
  withdrawn."
- The figure: the vendor's share, as ₦20,000, then "Your share of order
  AFV-2026-000142."
- The product and "Sold for ₦25,000".
- The receipt: "Sale amount", "Your share", "Available to withdraw".
- **Policy**: the withdrawable date is `paid_at` plus
  `COMMISSION_HOLD_DAYS` (`lib/site-config.ts`), applied by `heldUntil()` in
  `lib/jobs/order-email.ts`. The template prints the date it is given.
- Privacy: "The buyer's details are not included in this email. Your balance and
  every sale are on your dashboard."

---

## Affiliate commission notice

**When** a sale arrives through an affiliate link. **To** that affiliate.

| | |
| --- | --- |
| Subject | `Commission earned: {product title}` |
| Preheader | `{₦commission} for {product title}. Held until {date}.` |
| Kicker | `Commission` |
| Headline | `Commission earned` |
| Link | `Open your commissions →` (the affiliate host's home) |

**Body**

- Note: "This commission is held until {date} (West Africa Time). After that you
  can withdraw it."
- The figure: the commission, as ₦5,000, then "Your commission on order
  AFV-2026-000142."
- The product.
- The receipt: "Commission", "Available to withdraw", footnote "The rate is the
  one on the product when the sale was made."
- Privacy: "The buyer's details are not included in this email. Every commission
  is listed on your affiliate dashboard."

---

## Refund notice

**When** a refund has been issued. **To** the buyer.

| | |
| --- | --- |
| Subject | `Refund issued: {product title}` |
| Preheader | `{₦amount} went back to the account you paid with.` |
| Kicker | `Refund` |
| Headline | `Your refund was issued` |
| Chip | `Refunded` |
| Button | none: a refund needs no action from the person receiving it |

**Body**

- Note: "Downloads for this order have stopped. The link in your receipt no
  longer opens the files."
- The receipt: "Product", "Amount refunded", "Order AFV-2026-000142".
- "The money goes back to the account you paid with. How long it takes depends on
  that bank, not on us." (No promise about a bank's timing, because it is not
  ours to promise.)
- "If you did not ask for this refund, reply to this email or use the contact page
  and we will look at it with you."

---

## Payout confirmation code

**When** someone asks to change their payout account or request a withdrawal.
**To** that person.

| | |
| --- | --- |
| Subject | `Your Affilova confirmation code` |
| Preheader | `Use it to {action}. It expires in {minutes} minutes.` |
| Kicker | `Security` |
| Headline | `Your confirmation code` |
| Button | none: a code that arrived as a link would be a code anyone reading the inbox could use |

**Body**

- "Use this code to {request a withdrawal | change your payout account}:"
- The code, in the tinted box, under "Your code".
- **Policy**: "It expires in {minutes} minutes and works once. We will never ask
  you to read it out to anyone." The minutes come from the caller
  (`expiresInMinutes`), not from this copy.
- "If you did not request this, change your password and contact us."
- "The code was sent because someone signed in to your account and asked to
  {action}. If that was not you, the password change comes first."

---

## Withdrawal notices

**When** a withdrawal is paid, fails, is reversed or is not approved. **To** the
person who requested it. One template, four states: the subject, the headline,
the chip's word and the chip's colour change; the shape does not.

| State | Subject | Chip | Preheader |
| --- | --- | --- | --- |
| paid | `Your withdrawal was paid` | `Paid` | `The transfer has been sent. Your bank decides how soon it shows.` |
| failed | `Your withdrawal did not go through` | `Failed` | `Nothing left. The full amount is back in your available balance.` |
| reversed | `Your withdrawal was reversed` | `Reversed` | `Nothing left. The full amount is back in your available balance.` |
| rejected | `Your withdrawal was not approved` | `Rejected` | `Nothing left. The full amount is back in your available balance.` |

**Kicker** `Payout` · **Headline** the same words as the subject · **Button**
none.

**Body**

- The figure: what the person receives.
- The lead sentence, per state: "The transfer to your payout account has been
  sent." / "The transfer could not be completed." / "The transfer was sent back
  before it reached your account." / "We reviewed this request and did not
  approve it."
- The receipt: "Amount", "Fee", "You receive".
- **Policy**: the three amounts and the fee are computed before the template sees
  them, from `WITHDRAWAL_FEE` in `lib/site-config.ts` (2%, minimum ₦50, capped at
  ₦2,000). The template prints what it is given and never calculates a fee.
- The closing, per state: "How soon it shows in your account depends on your
  bank." / "The full amount is back in your available balance. You can request it
  again." For a rejection, the reason the reviewer wrote comes first: "Reason:
  {reason}. The full amount is back in your available balance."
- "Your account number is never included in our emails. Check the last four
  digits on your payout screen before you request the next one."
- **Policy**: "Payouts are sent {PAYOUT_DAYS_TEXT}. A request made at the weekend
  goes out on the next working day." `PAYOUT_DAYS_TEXT` is
  `lib/site-config.ts`; the template imports it and never types "Monday to
  Friday".

---

## VAT reminder

**When** a VAT return is due soon or overdue, once per month per reminder. **To**
finance and admin accounts.

| | |
| --- | --- |
| Subject (due) | `VAT for {period} is due on {date}` |
| Subject (overdue) | `VAT for {period} is overdue` |
| As it reads in September | `VAT for September 2026 is due on 21 October 2026` |
| Preheader | `{period}: {₦net payable} due {date}.` |
| Kicker | `Finance` |
| Headline | `A VAT return is due soon` / `A VAT return is overdue` |
| Chip | `Due soon` / `Overdue` |
| Button | `Open the VAT screen` |

**Body**

- The facts: "Period", "Due date", "Net payable".
- **Policy**: the due date is the period's own record, read by
  `vatReminderTargets()` in `lib/admin/db.ts` and written in Lagos time by
  `lib/catalog/format.ts`. The template prints the date; it does not work one out.
- "Export the month from the VAT screen, file it with the tax authority, pay, then
  record the payment reference." (or, when overdue: "The due date has passed. File
  and pay as soon as you can, then record the payment reference on the VAT
  screen.")
- "Sent to finance and admin accounts only, once for each month and each
  reminder."

This email states no VAT treatment and no opinion on who bears any processing
fee. It states the amount the ledger says is payable.

---

## Dispute deadline

**When** a dispute is open, due soon or overdue. **To** finance and admin
accounts.

| | |
| --- | --- |
| Subject (open) | `A dispute was opened on {order number}` |
| Subject (due soon) | `Evidence for {order number} is due soon` |
| Subject (overdue) | `Evidence for {order number} is overdue` |
| Preheader | `{order number}: {state words}.` |
| Kicker | `Finance` |
| Headline | `A dispute needs evidence` / `A dispute deadline has passed` |
| Chip | the state's own words: `Due in 2 days`, `Overdue by 1 day` |
| Button | `Open the dispute` |

**Body**

- The facts: "Order", "Amount", "Deadline". No buyer data, no reference lists.
- **Policy**: the deadline and its words come from `lib/disputes/deadline.ts`
  (`DUE_SOON_HOURS` is 48), already written in Lagos time by the caller.
- "A buyer has disputed a payment. Paystack needs our evidence before the
  deadline, and nothing is submitted automatically."
- What to send: "The payment, the delivery and the downloads. Open the dispute,
  attach what the order already proves, then send it to Paystack or record that
  you sent it there."
- "Sent once for each dispute and each deadline state, to finance and admin
  accounts only."

---

## Reconciliation alert

**When** the daily reconciliation finds a balance difference or leaves open
items, once per run date. **To** finance and admin accounts.

| | |
| --- | --- |
| Subject (open items) | `Reconciliation for {day} left {n} open` |
| Subject (difference) | `Reconciliation for {day} found a difference` |
| Preheader | `{day}: the balance agrees, or it does not, and how many items are open.` |
| Kicker | `Finance` |
| Headline | `The daily reconciliation needs a person` |
| Button | `Open reconciliation` |

**Body**

- "The run for {day} compared Paystack with our ledger and our orders. It flagged
  what it could not match. Nothing was changed automatically."
- The facts: "Day", "Balance difference", "Transactions checked", "Mismatches
  found", "Still open".
- "The two balances agree, so the open items are about individual transactions: a
  payment one side has and the other does not, an amount that differs, or a refund
  Paystack does not show." (or: "The two balances do not agree. A small difference
  is usually money in flight; a large one is a missed webhook or a transfer we did
  not write. Read the items before deciding anything.")
- "Each open item stays open until a person closes it with a note. One email is
  sent for each run date."

---

## System test

**When** an administrator presses Send test email on the Security page. **To** the
signed-in administrator, and nobody else.

| | |
| --- | --- |
| Subject | `Affilova email test` |
| Preheader | `A test from the Affilova admin console. Nothing was charged.` |
| Kicker | `Test` |
| Headline | `This is a test message` |
| Button | none |

**Body**

- "This message was sent from the Affilova admin console to check {what ran}."
- The facts: "Sent from", "Sent to", "Checked".
- "If you are reading it, the deployment can reach Brevo, the API key is accepted
  and the sender address is one Brevo will send from."
- "Nothing was created and nothing was charged."

---

## Supabase Auth: confirm signup

**When** someone signs up. **To** the address they used. Sent by Supabase, from
the file in `emails/dist/`.

| | |
| --- | --- |
| Subject | `Confirm your Affilova email address` |
| Preheader | `One click and your Affilova account is ready.` |
| Kicker | `Account` |
| Headline | `Confirm your email address` |
| Button | `Confirm my email` |

**Body**

- Note: "Confirm {{ .Email }} and the account is ready. The link works once and
  expires on its own."
- "If you did not sign up, you can ignore this email and the address will not be
  used."
- "Affilova never asks for your password by email."

---

## Supabase Auth: magic link

**When** someone asks for a sign-in link. **To** that address.

| | |
| --- | --- |
| Subject | `Your Affilova sign-in link` |
| Preheader | `Sign in to Affilova. The link works once.` |
| Kicker | `Account` |
| Headline | `Your sign-in link` |
| Button | `Sign in to Affilova` |

**Body**

- Note: "The link signs you in once. If it has expired, ask for another from the
  sign-in page: nothing is lost."
- "If you did not request this, you can ignore this email."
- "Affilova never asks for your password by email."

---

## Supabase Auth: reset password

**When** someone asks to reset a password. **To** that address.

| | |
| --- | --- |
| Subject | `Reset your Affilova password` |
| Preheader | `A password reset was requested for your Affilova account.` |
| Kicker | `Security` |
| Headline | `Choose a new password` |
| Button | `Choose a new password` |

**Body**

- Note: "The button opens Affilova and asks for a new password. Your current
  password keeps working until you set the new one."
- "If you did not request this, you can ignore this email. Your password has not
  changed."
- "Affilova never asks for your password by email."

---

## Supabase Auth: change email

**When** someone changes the address on their account. **To** the address being
added.

| | |
| --- | --- |
| Subject | `Confirm your new Affilova email address` |
| Preheader | `One click and Affilova starts using the new address.` |
| Kicker | `Security` |
| Headline | `Confirm your new email address` |
| Button | `Confirm new email address` |

**Body**

- Note: "The account moves to {{ .NewEmail }} once you confirm. Until then, this
  address stays the one we use."
- "If you did not request this, you can ignore this email."
- "Affilova never asks for your password by email."

---

## Every message, in the footer

The footer is the same in all thirteen messages, so it is written once:

- Why it arrived: "You are receiving this because …", in each message's own
  words.
- "Questions? Write to hello@affilova.com, or use the contact page."
  (`LEGAL.supportEmail` and `branding.contactUrl`.)
- "This is an account email about your own orders, payouts or sign-in, so there is
  no unsubscribe link." There is no marketing list, so there is nothing to
  unsubscribe from; saying so stops someone marking a receipt as spam instead.
- The registered identity: `legalIdentityLine(LEGAL)` from
  `lib/site-config.ts`: "Affilova is operated by WISDOM TECHNOLOGIES LIMITED,
  No.3 Chief Sir Sam Okereke Street, Umudike, Abia State (registration no. RC
  9107303)".
- A quiet row of the five pages that exist: Home, Contact, Terms, Privacy, Refund
  policy.

## What this document does not say

- Who pays a payment processor's processing fee. The fee on a withdrawal is the
  platform's own fee, and it is the only fee any email mentions.
- Any VAT treatment. The VAT reminder states the amount the ledger says is
  payable and nothing about how it is treated.
