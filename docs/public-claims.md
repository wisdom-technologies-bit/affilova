# Public claims register

Every factual sentence on `/pricing`, `/for-vendors` and `/for-affiliates`, with the
file and line that proves it. A claim that could not be proven from this repository
is not on a page; it is in "Not stated" at the foot of this file, with the reason.

Line numbers are as of the branch `feat/public-pricing-vendors-affiliates`. A test
in `tests/public-pages.test.ts` fails if a page prints a fee, a limit or a window
that is not the constant cited here, and `tests/public-pages.test.ts` also fails if
one of the three pages grows a number that `lib/site-config.ts` does not hold.

Two things no page states, and no claim here asserts: who bears the payment
processor's fee, and how VAT is applied. Both are open owner decisions. The pages
say "Amounts are shown before any applicable taxes." and stop there.

## Where the numbers come from

| Number | Value | Proof |
| --- | --- | --- |
| Platform fee | 10% | `lib/site-config.ts:43` |
| Withdrawal fee | 2%, minimum ₦50, cap ₦2,000 | `lib/site-config.ts:45-49` |
| Minimum withdrawal | ₦5,000 | `lib/site-config.ts:51` |
| Commission hold | 7 days | `lib/site-config.ts:53` |
| Shortest refund window | 24 hours | `lib/site-config.ts:55` |
| Commission range | 5% to 80% | `lib/site-config.ts:57-60` |
| Payout days | Monday to Friday | `lib/site-config.ts:62` |
| Price range | ₦100 to ₦10,000,000 | `lib/catalog/schemas.ts:16-17`, enforced at `supabase/migrations/20261114000100_catalog.sql:130-131` |
| Commission range in the database | 500 to 8000 basis points | `supabase/migrations/20261114000100_catalog.sql:138-139` |

The pages do not hold these numbers. `lib/pricing/rules.ts:52-73` reads each one and
builds `PRICING_RULES`, and the three pages import that. `tests/public-pages.test.ts`
changes a constant, renders each page again and fails if the page did not change.

## /pricing

### Hero and the three parties

| Claim | Proof |
| --- | --- |
| One platform fee, one commission, one transfer fee | `lib/site-config.ts:43`, `:57-60`, `:45-49` |
| The platform fee is 10% of each sale price | `lib/site-config.ts:43`; the database takes it as `platform_fee_bps` at `supabase/migrations/20261116000200_commerce_core.sql:594-597` |
| Commission comes out of the same price, not on top of it | `supabase/migrations/20261116000200_commerce_core.sql:605` (`v_vendor := p_price_kobo - v_platform - v_affiliate`) |
| The parts always add up to the price | `supabase/migrations/20261116000200_commerce_core.sql:553-557` (the function's own contract), proven over 2,000 random inputs by `lib/pricing/parity.fixture.ts` and `lib/pricing/fees.test.ts` |
| Vendors set the commission per product, 5% to 80% | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139` |
| Affiliates earn the commission the vendor set | `supabase/migrations/20261116000200_commerce_core.sql:600-604` (the affiliate share is the price times the commission) |
| Commission is held 7 days after the order is paid | `lib/site-config.ts:53`; `supabase/migrations/20261116000200_commerce_core.sql:1228`, `:1234` (`available_at = paid_at + hold days`), written onto the affiliate credit at `:1281` |
| Withdrawals cost 2%, at least ₦50, at most ₦2,000 | `lib/site-config.ts:45-49`; `supabase/migrations/20261116000200_commerce_core.sql:653-654` (`greatest` then `least`) |
| Payment is taken at checkout through Paystack | `lib/commerce/actions.ts:13` (`initializeTransaction` from `lib/paystack/client`) |
| No account is needed to buy | `supabase/migrations/20261116000200_commerce_core.sql:175-176`: `buyer_user_id` is nullable, `buyer_email` is not |
| A product file has to pass the security scan before a download is allowed | `supabase/migrations/20261115000100_malware_scanning.sql:39` (the `scan_required` setting defaults to true), `:687` (the download claim refuses a file whose status is not `clean`) |

### The calculator

| Claim | Proof |
| --- | --- |
| The arithmetic is the same as the ledger's, down to the kobo | `lib/pricing/fees.ts` mirrors `compute_split` and `compute_withdrawal_fee`; `lib/pricing/fees.test.ts` runs both against the same fixture for 2,000 inputs, and the property that the three parts sum to the price |
| A price between ₦100 and ₦10,000,000 | `lib/catalog/schemas.ts:16-17`; `supabase/migrations/20261114000100_catalog.sql:130-131` |
| A commission inside the range | `lib/site-config.ts:57-60` |

### When the money moves

| Claim | Proof |
| --- | --- |
| A buyer pays at checkout through Paystack | `lib/commerce/actions.ts:13` |
| A refund inside the product's window is approved automatically | `supabase/migrations/20261116000200_commerce_core.sql:1688-1689` (`v_auto := now() <= paid_at + refund_window_hours`), written as `auto_approved` at `:1692-1698` |
| Commission is held 7 days from payment either way | `supabase/migrations/20261116000200_commerce_core.sql:1234`: the hold is measured from `paid_at`, not from the end of the refund window |
| When the hold ends, the commission moves to the available balance | `supabase/migrations/20261116000200_commerce_core.sql:362-363` (`available_at` is what separates the two balances), `:1281` |
| Withdrawals start at ₦5,000 | `lib/site-config.ts:51`; refused below it at `supabase/migrations/20261116000200_commerce_core.sql:645-647` |
| Transfers are sent Monday to Friday | `lib/site-config.ts:62`; `supabase/migrations/20261116000200_commerce_core.sql:660` (`public.is_payout_day`) |
| A refund window is at least 24 hours, chosen by the vendor | `lib/site-config.ts:55`; `supabase/migrations/20261114000100_catalog.sql:142-143` (`BETWEEN 24 AND 720`) |
| The hold is separate from the refund window | `supabase/migrations/20261116000200_commerce_core.sql:1234` against `:1688-1689`: two different intervals, read from two different settings |

### The withdrawal table

| Claim | Proof |
| --- | --- |
| A 2% transfer fee, at least ₦50, never more than ₦2,000 | `lib/site-config.ts:45-49` |
| These rows are computed, not typed | `app/pricing/page.tsx:76-90` calls `computeWithdrawalFee` per row; no fee is written as a literal |
| The last row is above the point where 2% passes ₦2,000 | ₦250,000 at 2% is ₦5,000, above the ₦2,000 cap at `lib/site-config.ts:48`; the cap is applied at `supabase/migrations/20261116000200_commerce_core.sql:654` |

### Refunds

| Claim | Proof |
| --- | --- |
| A refund inside the window is approved automatically | `supabase/migrations/20261116000200_commerce_core.sql:1688-1689` |
| The window is at least 24 hours and the vendor sets it | `lib/site-config.ts:55`; `supabase/migrations/20261114000100_catalog.sql:142-143` |
| The buyer is refunded in full | `supabase/migrations/20261116000200_commerce_core.sql:1859-1861` (`partial_refund_unsupported` unless the amount equals the order total) |
| The download is revoked | `supabase/migrations/20261116000200_commerce_core.sql:1921-1925` (entitlements get `revoked_at`, reason `refund`) |
| After the window the vendor decides | `supabase/migrations/20261116000200_commerce_core.sql:1632-1633` (the function's own contract) and `:1727` (`decide_refund`, vendor or staff) |
| The commission is taken back from the affiliate's balance | `supabase/migrations/20261116000200_commerce_core.sql:1906-1909` (a debit entry against the affiliate for `affiliate_commission_kobo`) |

### The FAQ on /pricing

| Question | Answer's claim | Proof |
| --- | --- | --- |
| What does Affilova charge? | 10% of the sale price, split three ways | `lib/site-config.ts:43`; `supabase/migrations/20261116000200_commerce_core.sql:594-605` |
| Who sets the affiliate commission? | The vendor, per product, 5% to 80%, set at creation, stated on every marketplace card | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139`; `components/affiliate/marketplace-card.tsx:28-36` (the card's commission is the stored percentage) |
| When does an affiliate get paid? | Held 7 days, then available, withdrawals from ₦5,000, sent Monday to Friday | `lib/site-config.ts:53`, `:51`, `:62`; `supabase/migrations/20261116000200_commerce_core.sql:1234`, `:645-647`, `:660` |
| What does a withdrawal cost? | 2%, at least ₦50, at most ₦2,000, and ₦100 on the ₦5,000 minimum | `lib/site-config.ts:45-49`; the ₦100 is computed at `lib/public/faq.ts:48` from those constants, not typed |
| How long is the refund window? | At least 24 hours, set by the vendor, automatic inside it | `lib/site-config.ts:55`; `supabase/migrations/20261114000100_catalog.sql:142-143`; `supabase/migrations/20261116000200_commerce_core.sql:1688-1689` |
| What happens to commission when an order is refunded? | Written back to the ledger, commission taken back, full order only | `supabase/migrations/20261116000200_commerce_core.sql:1888-1912`, `:1859-1861` |
| Do these amounts include tax? | No, and no rate is stated | No tax rate exists in `lib/site-config.ts`; `orders.tax_kobo` exists at `supabase/migrations/20261116000200_commerce_core.sql:182` and is 0 unless a tax line is written. Open owner decision, see below |
| How should I read the calculator? | Same arithmetic as the ledger, an example | `lib/pricing/fees.ts`, `lib/pricing/fees.test.ts` |

## /for-vendors

### How selling works

| Claim | Proof |
| --- | --- |
| Sign up with an email address and confirm it | `supabase/migrations/20261112000100_foundation.sql:123-131` (roles hang off a confirmed profile); the confirmation flow is `app/hosts/account/profile/page.tsx` |
| One account can sell and promote | `supabase/migrations/20261112000100_foundation.sql:123-131`: `user_roles` is keyed on `(user_id, role)`, so one user holds both rows |
| A business name and a store address | `supabase/migrations/20261113000100_roles_onboarding.sql:89-96` |
| The store address cannot be changed afterwards | `supabase/migrations/20261113000100_roles_onboarding.sql:174-180`: the column grant is `(business_name, support_email, phone)` only, so `slug` cannot be updated by its owner |
| A product has a title, description, category, price, image, file, commission and refund window | `supabase/migrations/20261114000100_catalog.sql:120-145` (the columns) and `supabase/migrations/20261115000100_malware_scanning.sql:713-721` (readiness refuses a product missing any of them, including the cover image and the file) |
| A reviewer approves it | `supabase/migrations/20261114000100_catalog.sql:1007` (`approve`, admin or moderator, `submitted` to `live`) |
| The file has to pass the security scan | `supabase/migrations/20261115000100_malware_scanning.sql:834-861` (the approve branch refuses when any uploaded file is not `clean`) |
| Then you approve affiliates, or switch on automatic approval | `supabase/migrations/20261114000100_catalog.sql:140-141` (`open`, `approval`, `invite`) |

### What you control

| Claim | Proof |
| --- | --- |
| The commission, per product, 5% to 80% | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139` |
| Who may promote it: open, approval required, or invite only | `supabase/migrations/20261114000100_catalog.sql:140-141` |
| The refund window, at least 24 hours | `lib/site-config.ts:55`; `supabase/migrations/20261114000100_catalog.sql:142-143` |
| A store page at your own address | `app/store/[slug]/page.tsx`; the slug is the vendor's, from `supabase/migrations/20261113000100_roles_onboarding.sql:93-96` |
| A product page with title, description, image, price and the commission | `components/affiliate/marketplace-card.tsx:28-36` (the commission and the price are the stored values) |

### What is built in

| Claim | Proof |
| --- | --- |
| A buyer's download is a signed link that expires in five minutes | `lib/commerce/download.ts:23` (`DOWNLOAD_URL_SECONDS = 300`) |
| It is never logged | `lib/commerce/download.ts:19-20` (a presigned URL is returned and never logged, not even at debug level) |
| A product cannot go live until its file is scanned clean | `supabase/migrations/20261115000100_malware_scanning.sql:834-861` |
| A buyer cannot download until it is scanned clean | `supabase/migrations/20261115000100_malware_scanning.sql:687` |
| Every paid order has a receipt a buyer can print or save as a PDF | `app/hosts/account/receipts/page.tsx:27` |
| Payment is taken by Paystack at checkout | `lib/commerce/actions.ts:13` |
| A buyer needs an email address, not an account | `supabase/migrations/20261116000200_commerce_core.sql:175-176` |
| Each sale, its split and every refund request are on one screen | `app/hosts/merchant/products/[id]/page.tsx` and `lib/merchant/actions.ts:279` (the daily series carries gross, net and orders) |
| Gross sales per day, where the money went, and the days that brought orders | `lib/merchant/actions.ts:279-320`; `supabase/migrations/20261121000200_account_vendor_read_models.sql:450-457` |

### The vendor FAQ

| Question | Answer's claim | Proof |
| --- | --- | --- |
| What can I sell? | Digital products, a file, up to the download limit you set | `supabase/migrations/20261114000100_catalog.sql:144-145` (`max_downloads` 1 to 100, default 5) |
| What does Affilova charge me? | 10% of each completed sale, out of the sale price | `lib/site-config.ts:43`; `supabase/migrations/20261116000200_commerce_core.sql:594-605` |
| Who decides the commission? | You do, per product, 5% to 80% | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139` |
| Who is allowed to promote my product? | Open, approval required, or invite only; with approval an affiliate applies and you decide | `supabase/migrations/20261114000100_catalog.sql:140-141`; `components/affiliate/marketplace-card.tsx:59-78` |
| What happens after I submit a product? | It goes to review, then the marketplace, and the file must pass the scan | `supabase/migrations/20261114000100_catalog.sql:1007`; `supabase/migrations/20261115000100_malware_scanning.sql:834-861` |

## /for-affiliates

### How promoting works

| Claim | Proof |
| --- | --- |
| Sign up, then set up an affiliate profile with a username | `supabase/migrations/20261118000200_affiliate_tracking.sql` (the affiliate profile table and its handle); `lib/affiliate/definitions.ts` |
| Every live product is listed with its price and the commission it pays | `components/affiliate/marketplace-card.tsx:28-36` |
| A product open to any affiliate gives a link straight away; on one that needs approval you apply and the vendor decides | `supabase/migrations/20261114000100_catalog.sql:140-141`; `components/affiliate/access-request-dialog.tsx` |
| Copy the link, download its QR code, or send it to WhatsApp, X, Facebook or Telegram | `components/affiliate/qr-dialog.tsx:17`; `components/affiliate/share-links.tsx:21-47` |
| Clicks, unique clicks, orders and commission, per link and per day | `lib/affiliate/definitions.ts:20-40`; `components/affiliate/analytics-panel.tsx:69-99` |
| When commission clears the 7-day hold, request a withdrawal from ₦5,000 | `lib/site-config.ts:53`, `:51`; `supabase/migrations/20261116000200_commerce_core.sql:1234`, `:645-647` |

### What you can see

| Claim | Proof |
| --- | --- |
| Every visit through one of your links | `supabase/migrations/20261118000200_affiliate_tracking.sql` (the clicks table and its insert path) |
| A click is unique when the same visitor has not been counted in the previous 30 minutes | `supabase/migrations/20261118000200_affiliate_tracking.sql:133`, `:834`, `:913` (`created_at > now() - interval '30 minutes'`) |
| Paid orders attributed to one of your links | `lib/affiliate/definitions.ts:26-30` |
| Conversion is orders divided by unique clicks | `lib/affiliate/definitions.ts:31-35` |
| Pending balance is still inside the hold; available has cleared it | `supabase/migrations/20261116000200_commerce_core.sql:362-363`, `:1281` |
| Each link has its own clicks, unique clicks, orders and commission | `components/affiliate/links-view.tsx`; `lib/affiliate/definitions.ts` |
| A link can carry a label | `supabase/migrations/20261118000200_affiliate_tracking.sql:108` |
| Every link has a QR code, ready to download and print | `components/affiliate/qr-dialog.tsx:17` |
| Share buttons for WhatsApp, X, Facebook and Telegram, opening with your link and the product title | `components/affiliate/share-links.tsx:21-47` |

### The worked example

| Claim | Proof |
| --- | --- |
| A product at ₦5,000 with the commission at 43% | `app/for-affiliates/page.tsx:141-146` computes both from `DEFAULT_SCENARIO` (`lib/pricing/rules.ts:79-93`: the price is the withdrawal minimum, the commission is the middle of the range) |
| You earn ₦2,150 per sale before the withdrawal fee | `computeSplit` at `app/for-affiliates/page.tsx:146-151`, from the same function the ledger uses |
| The split adds up to the price | `lib/pricing/fees.test.ts` (the property), against `supabase/migrations/20261116000200_commerce_core.sql:605` |
| On the ₦5,000 minimum the withdrawal fee is ₦100 | `app/for-affiliates/page.tsx:152-156` calls `computeWithdrawalFee`; 2% of ₦5,000 is ₦100, above the ₦50 floor and below the ₦2,000 cap |
| It is an example, not a forecast | The label and the sentence at `app/for-affiliates/page.tsx:263-266`, `:305-313`; the page links `/earnings-disclaimer` |
| Transfers are sent Monday to Friday to the bank account you saved | `lib/site-config.ts:62`; `supabase/migrations/20261116000200_commerce_core.sql:660`; `lib/payouts/controls-db.ts:87` (the saved payout account) |
| A refund takes its commission back out of your balance | `supabase/migrations/20261116000200_commerce_core.sql:1906-1909` |

### The affiliate FAQ

| Question | Answer's claim | Proof |
| --- | --- | --- |
| How do I start promoting a product? | An affiliate profile with a username, then the marketplace; open products give a link at once, approval products wait for the vendor | `supabase/migrations/20261114000100_catalog.sql:140-141`; `components/affiliate/access-request-dialog.tsx` |
| Where do I share my link? | Anywhere; QR, WhatsApp, X, Facebook and Telegram; links can be labelled | `components/affiliate/qr-dialog.tsx:17`; `components/affiliate/share-links.tsx:21-47`; `supabase/migrations/20261118000200_affiliate_tracking.sql:108` |
| When is my commission available? | Held 7 days after the order is paid, pending until then | `lib/site-config.ts:53`; `supabase/migrations/20261116000200_commerce_core.sql:1234`, `:362-363` |
| When can I withdraw, and what does it cost? | From ₦5,000, 2% at least ₦50 and capped at ₦2,000, sent Monday to Friday | `lib/site-config.ts:51`, `:45-49`, `:62`; `supabase/migrations/20261116000200_commerce_core.sql:645-647`, `:653-654`, `:660` |
| What do the numbers on my dashboard mean? | Clicks, unique clicks (30 minutes), orders, conversion as orders over unique clicks | `supabase/migrations/20261118000200_affiliate_tracking.sql:913`; `lib/affiliate/definitions.ts:20-40` |

## / (the home page)

The home page is built from the same constants and the same ledger as the three pages above, so most
of its rows point at the same proof. Two conventions carry over: a row that names a function instead
of a line is anchored to the function, because a line inside a migration moves when the migration is
reapplied; and nothing here is a count, a rating or a forecast, because the app publishes none.

`tests/home-page.test.ts` renders the page, takes every sentence of seven words or more, strips the
digits, and fails if the words are not in this file. `tests/public-pages.test.ts` fails if the page
shows a number that is not a constant, a computed example or a numbered step.

### Hero

| Claim | Proof |
| --- | --- |

| A vendor lists a product and sets the commission. | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139` (the commission is a column on the product) |
| A customer pays, and the sale is split the moment it clears. | `supabase/migrations/20261116000200_commerce_core.sql:594-605` (the split runs in the function that records a confirmed payment), `:553-557` |
| The commission comes out of the same price. | `supabase/migrations/20261116000200_commerce_core.sql:605` (`v_vendor := p_price_kobo - v_platform - v_affiliate`) |
| Every checkout is a Paystack transaction, and an order is paid only when Paystack confirms it. | `lib/commerce/actions.ts:13` (`initializeTransaction`); `supabase/migrations/20261116000200_commerce_core.sql:1149-1151` (a confirmation whose amount or currency does not match is refused and audited) |
| Withdrawals go to the bank account you saved, with a transfer fee that has a floor and a cap. | `supabase/migrations/20261122000100_payouts.sql` (the transfer is created against the saved recipient); `lib/site-config.ts:45-49`; `supabase/migrations/20261116000200_commerce_core.sql:653-654` |
| The buyer gets a receipt by email, and the same receipt is in their account. | `lib/email/templates.ts:66` (`purchaseReceiptEmail`); `app/hosts/account/receipts/page.tsx:27` |
### How it works

| Claim | Proof |
| --- | --- |

| Four steps from a product to a payout | The four steps below, each proven in this section |
| The order the screens ask for them in. | The four steps below, each proven in this section |
| Nothing on this page happens automatically: each step is a decision somebody makes. | `supabase/migrations/20261114000100_catalog.sql:150-151` (a person reviews a product); `supabase/migrations/20261116000200_commerce_core.sql:1149-1151` (a payment is confirmed, not assumed) |
| Set the price and the commission it pays, from 5% to 80% of the sale. | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139` |
| The product goes to review, and its file is scanned. | `supabase/migrations/20261114000100_catalog.sql:150-151` (`reviewed_at`, `reviewed_by`); `supabase/migrations/20261115000100_malware_scanning.sql:39` |
| A product that is open to any affiliate gives a link straight away. | `supabase/migrations/20261118000200_affiliate_tracking.sql` (the three promotion modes: open, approval required, invite only) |
| One that needs approval goes to the vendor first. | `supabase/migrations/20261118000200_affiliate_tracking.sql` (the approval-required mode and its request) |
| Each link carries the affiliate and the product. | `supabase/migrations/20261118000200_affiliate_tracking.sql` (a link row holds `affiliate_id` and `product_id`) |
| The buyer enters an email and pays on Paystack's checkout page. | `lib/commerce/actions.ts:13`; `supabase/migrations/20261116000200_commerce_core.sql:175-176` |
| No account is needed to buy, and the download link goes to the email they entered. | `supabase/migrations/20261116000200_commerce_core.sql:175-176` (`buyer_user_id` is nullable, `buyer_email` is not); `lib/email/templates.ts:66` |
| The moment the payment is confirmed, one sale becomes three: the affiliate's commission, Affilova's 10% fee, and the vendor's share. | `supabase/migrations/20261116000200_commerce_core.sql:594-605`; `lib/site-config.ts:43` |
| Each part is written to the ledger. | `supabase/migrations/20261116000200_commerce_core.sql:1281` (the affiliate credit is written with its `available_at`) |
### If you sell

| Claim | Proof |
| --- | --- |

| List once, let affiliates bring the buyers | The three benefits below, each proven in this section |
| You publish the product, you set what it pays, and you decide who may promote it. | `supabase/migrations/20261114000100_catalog.sql:138-139`; `supabase/migrations/20261118000200_affiliate_tracking.sql` (the promotion mode is a product setting) |
| The card in the marketplace states the rate it pays. | `components/marketplace/product-card.tsx:28-36` |
| Open to any affiliate, approval required, or invite only. | `supabase/migrations/20261118000200_affiliate_tracking.sql` |
| With approval required, you accept or decline each request. | `supabase/migrations/20261118000200_affiliate_tracking.sql` (the request and its decision) |
| You keep the rest of the price | `supabase/migrations/20261116000200_commerce_core.sql:605` |
| The 10% platform fee and the affiliate commission come out of the sale price, not on top of it. | `lib/site-config.ts:43`; `supabase/migrations/20261116000200_commerce_core.sql:605` |
### If you promote

| Claim | Proof |
| --- | --- |

| Pick a product, share a link, watch the sales | The three benefits below, each proven in this section |
| Every live product states its price and the commission it pays before you take a link, so you can pick on the numbers. | `components/marketplace/product-card.tsx:28-36` |
| Every link has a QR code and share buttons for WhatsApp, X, Facebook and Telegram, and you can label a link to tell your places apart. | `components/affiliate/qr-dialog.tsx:17`; `components/affiliate/share-links.tsx:21-47`; `supabase/migrations/20261118000200_affiliate_tracking.sql:108` |
| Clicks, unique clicks, paid orders and conversion are listed per link and per day, so you can see which one is working. | `lib/affiliate/definitions.ts:20-40`; `components/affiliate/analytics-panel.tsx:69-99` |
| Then it moves to your available balance, and you withdraw from ₦5,000 to the bank account you saved. | `supabase/migrations/20261116000200_commerce_core.sql:1228-1234`; `lib/site-config.ts:51`; `supabase/migrations/20261122000100_payouts.sql` |
### The arithmetic

| Claim | Proof |
| --- | --- |

| One example: a ₦5,000 product with the commission at 43%, which is the middle of the range a vendor can choose. | `lib/pricing/rules.ts` (`DEFAULT_SCENARIO`); `lib/pricing/fees.ts` (`computeSplit`); `lib/site-config.ts:57-60`. The commission shown is the default scenario's, not a recommendation |
| Commission is held for 7 days after the order is paid. | `lib/site-config.ts:53`; `supabase/migrations/20261116000200_commerce_core.sql:1234`, `:1281` |
| A withdrawal costs 2%, at least ₦50 and at most ₦2,000. | `lib/site-config.ts:45-49`; `supabase/migrations/20261116000200_commerce_core.sql:653-654` |
### Built in

| Claim | Proof |
| --- | --- |

| Not a roadmap: each of these is in the code today, and each has a line in the register behind it. | The six rows below, each proven in this section |
| A staff account cannot reach the admin area without a second factor, and the session is checked again on the way in. | `lib/identity/mfa-actions.ts:27`; `lib/identity/mfa.ts:216` (`currentLevel !== "aal2"` refuses) |
| A withdrawal needs a code sent to the account's email before the transfer is released. | `supabase/migrations/20261123000100_payout_controls.sql:25` (`step_up_codes`); `supabase/migrations/20261122000100_payouts.sql:1169` (no transfer is released without a code) |
| A download link has an expiry, and the product's own download limit applies to it. | `supabase/migrations/20261116000200_commerce_core.sql:305` (`expires_at` on the download token), `:974` (the expiry is computed); `supabase/migrations/20261114000100_catalog.sql:144-145` (`max_downloads`) |
| Every product file is scanned, and every product is reviewed before it appears in the marketplace. | `supabase/migrations/20261115000100_malware_scanning.sql:39`, `:687`; `supabase/migrations/20261114000100_catalog.sql:150-151` |
| A refund is written back to the ledger, and the buyer's download stops working. | `supabase/migrations/20261116000200_commerce_core.sql:1859-1861` (a full refund only), `:1921-1925` (`revoked_at` with reason `refund`) |
| An order that is never paid expires on its own, so a checkout cannot sit there open. | `supabase/migrations/20261116000200_commerce_core.sql:193` (`orders.expires_at` is NOT NULL), `:968-975` (the expiry is computed from `order_expiry_hours`) |
### Questions

| Claim | Proof |
| --- | --- |

| Eight answers this page can give from the code, including the two that decide most people: what it costs and when the money arrives. | The eight answers in `lib/public/faq.ts` (`HOME_FAQ`), each proven in the rows below |
| A vendor lists a product and sets the commission it pays, an affiliate shares a tracked link, and a customer pays at checkout. | `supabase/migrations/20261114000100_catalog.sql:138-139`; `supabase/migrations/20261118000200_affiliate_tracking.sql`; `lib/commerce/actions.ts:13` |
| The sale is split three ways at the moment it is paid. | `supabase/migrations/20261116000200_commerce_core.sql:594-605` |
| Affilova keeps 10% of the sale price. | `lib/site-config.ts:43` |
| The affiliate commission comes out of the same price, so the vendor keeps the rest. | `supabase/migrations/20261116000200_commerce_core.sql:605` |
| The pricing page lists the one other fee, which is charged on a withdrawal rather than on a sale. | `lib/site-config.ts:45-49`; `app/pricing/page.tsx` (the fee table) |
| Commission is held for 7 days after the order is paid, in case it is refunded. | `lib/site-config.ts:53`; `supabase/migrations/20261116000200_commerce_core.sql:1234` |
| When the hold ends it moves to the available balance, and a withdrawal can be requested from ₦5,000. | `supabase/migrations/20261116000200_commerce_core.sql:1228-1234`; `lib/site-config.ts:51` |
| A withdrawal costs 2%, at least ₦50 and at most ₦2,000, and transfers are sent Monday to Friday. | `lib/site-config.ts:45-49`, `:62` |
| The vendor's share of the sale is credited when the order is paid, after the platform fee and any affiliate commission come out of the price. | `supabase/migrations/20261116000200_commerce_core.sql:605`, `:1276` (`available_at = paid_at + hold days` on the vendor credit) |
| It is held for the same 7 days, then withdrawn from ₦5,000 to a saved bank account, with transfers sent Monday to Friday. | `supabase/migrations/20261116000200_commerce_core.sql:1276`; `lib/site-config.ts:51`, `:62` |
| A refund requested inside the product's window is approved automatically; the window is at least 24 hours and the vendor sets it. | `supabase/migrations/20261116000200_commerce_core.sql:1688-1698`; `lib/site-config.ts:55`; `supabase/migrations/20261114000100_catalog.sql:142-143` |
| The refund is written back to the ledger, the commission on that order is taken back from the affiliate's balance, and the buyer's download stops working. | `supabase/migrations/20261116000200_commerce_core.sql:1906-1908` (the commission is written back on the same ledger), `:1921-1925` |
| Card details are entered on Paystack's checkout page, not on Affilova: the checkout sends the buyer there and what comes back is a payment reference. | `lib/commerce/actions.ts:13` (`initializeTransaction` returns an authorization URL); `supabase/migrations/20261116000200_commerce_core.sql:1149-1151` (the reference is verified on the way back) |
| Affilova records the order and marks it paid only when Paystack confirms the amount and the currency match. | `supabase/migrations/20261116000200_commerce_core.sql:1149-1151` |
| Anyone with an account can set up a store and submit a product. | `app/hosts/merchant` (the store setup route); `supabase/migrations/20261114000100_catalog.sql` (a store is created per owner, a product per store) |
| A product is reviewed before it appears in the marketplace, and its file has to pass a security scan before a download is allowed. | `supabase/migrations/20261114000100_catalog.sql:150-151`; `supabase/migrations/20261115000100_malware_scanning.sql:687` |
| To sell, set up your store and add a product with its price and commission. | `app/hosts/merchant` (store setup and the product form); `supabase/migrations/20261114000100_catalog.sql:130-131`, `:138-139` |
| To promote, choose a username, browse the marketplace, and take a link from a product that is open to any affiliate or apply to one that needs approval. | `supabase/migrations/20261118000200_affiliate_tracking.sql` (the username and the three promotion modes) |
| The pricing page has the fees in full, and every product's refund window is 24 hours or longer. | `app/pricing/page.tsx`; `lib/site-config.ts:55` |
| Set the price and the commission, and the 10% fee is the only thing Affilova takes. | `lib/site-config.ts:43`; `supabase/migrations/20261116000200_commerce_core.sql:605` |
## Not stated

Claims that a page could plausibly carry, which this repository cannot prove, so no
page states them.

| Not stated | Why |
| --- | --- |
| Who pays Paystack's processing fee | `lib/commerce` records `processor_fee_kobo` on the order (`supabase/migrations/20261116000200_commerce_core.sql:1240`) but nothing decides whether it is netted from the vendor, the platform or added to the buyer. Open owner decision. |
| Any VAT rate, and who bears VAT | `orders.tax_kobo` exists (`supabase/migrations/20261116000200_commerce_core.sql:182`) and `order_tax_lines` is summed at `:1883-1886`, but no rate is configured in `lib/site-config.ts` and no page names one. The pages say only "Amounts are shown before any applicable taxes." Open owner decision. |
| How many affiliates, vendors or products are on the platform | No count is published anywhere in the app, and inventing one is the exact failure the copy rules forbid. |
| Testimonials, ratings, review scores | `components/marketplace/product-card.tsx:9-11` records that the product card carries no rating for this reason. |
| Average earnings, "earn up to", income ranges | No historical earnings data exists to support one; the worked example is arithmetic, labelled an example. |
| Uptime, response times, support hours | No measurement or commitment exists in the code. |
| A public product detail page showing the commission | There is no public product detail route yet (only `app/store/[slug]/page.tsx`), so the pages point at the marketplace card, which does show the commission (`components/affiliate/marketplace-card.tsx:28-36`). |

## Open owner decisions

1. **The payment processor's fee.** Who pays it, and whether it appears on the
   pricing page as a separate line. The pages currently do not mention it.
2. **VAT.** Whether it is charged, at what rate, and who bears it. The pages say
   "Amounts are shown before any applicable taxes." and state no rate.

Both are reported at the end of the build report as well.
