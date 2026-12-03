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

Every sentence on the front page, in the order the page says it. The page is built
from `lib/public/home.ts`, and `tests/public-home.test.ts` fails if a claim in that
file has no row here, so a sentence cannot reach the page without its proof.

Line numbers are as of the branch `feat/homepage`.

### The hero

| Claim | Proof |
| --- | --- |
| Sell digital products. Pay affiliates when they sell. | the split is computed when an order is marked paid: `supabase/migrations/20261116000200_commerce_core.sql:1227-1234` (`v_available_at := v_paid_at + hold`), `:592-604` (`compute_split`), `:1281` (the affiliate credit) |
| List a product, set the commission you will pay, and affiliates get a tracked link. Every sale is split at payment and written to one ledger. | `supabase/migrations/20261114000100_catalog.sql:138-141`; `supabase/migrations/20261118000200_affiliate_tracking.sql`; `supabase/migrations/20261116000200_commerce_core.sql:592-604`, `:810`, `:1281` |
| The platform fee is 10% of each sale. Commission comes out of the same price, not on top of it. | `lib/site-config.ts:43`; `supabase/migrations/20261116000200_commerce_core.sql:604` |

### The facts strip

| Claim | Proof |
| --- | --- |
| Payments by Paystack | `lib/commerce/actions.ts:13` (`initializeTransaction` from `lib/paystack/client`) |
| Checkout takes card, bank, USSD or a bank transfer. | `lib/paystack/client.ts:38` (`CHECKOUT_CHANNELS`) |
| Every file is scanned | `supabase/migrations/20261115000100_malware_scanning.sql:39` (`scan_required` defaults to true) |
| A download is refused until the file passes the scan. | `supabase/migrations/20261115000100_malware_scanning.sql:683-690` (the download claim refuses a file whose `scan_status` is not `clean`) |
| Payouts Monday to Friday | `lib/site-config.ts:62`; `supabase/migrations/20261116000200_commerce_core.sql:660-662` (`is_payout_day`) |
| Transfers go to the bank account you saved. | `lib/payouts/db.ts:100` (`set_payout_account`); read again by the transfer at `lib/payouts/service.ts:285` |
| A receipt for every order | `app/hosts/account/receipts/page.tsx:14` (only `paid`, `refunded` and `disputed` orders are listed); `components/account/receipt.tsx` |
| Each paid order keeps one in the buyer's account. | `app/hosts/account/receipts/page.tsx:14-19` |

### How it works

| Claim | Proof |
| --- | --- |
| A vendor lists a product | `supabase/migrations/20261114000100_catalog.sql:130-145` (price, commission, refund window, download limit); the review states in the same file |
| Title, description, price, the file the buyer downloads, the commission and the refund window. A reviewer approves it before it appears in the marketplace. | `supabase/migrations/20261114000100_catalog.sql:130-145`; `supabase/migrations/20261115000100_malware_scanning.sql:39` |
| An affiliate takes a link | `supabase/migrations/20261114000100_catalog.sql:140-141` (`affiliate_approval`); `components/affiliate/access-request-dialog.tsx` |
| An affiliate picks a product from the marketplace. On a product open to any affiliate the link is immediate; on one that needs approval, the vendor decides. | `supabase/migrations/20261114000100_catalog.sql:140-141`; `components/affiliate/access-request-dialog.tsx` |
| A customer pays at checkout | `lib/commerce/actions.ts:13`, `:39` (`startCheckoutAction`) |
| The buyer enters an email address and pays on Paystack. No account is needed to buy, and the download link goes to that address. | `components/commerce/purchase-card.tsx` (an email field, a name field, then the Paystack payment); `supabase/migrations/20261116000200_commerce_core.sql:175-176` (`buyer_email` required, `buyer_user_id` nullable) |
| The sale is split and recorded | `supabase/migrations/20261116000200_commerce_core.sql:592-604`, `:810`, `:1281` |
| At payment the price divides three ways: the affiliate's commission, the platform fee, and the rest to the vendor. Every part is written to the ledger. | `supabase/migrations/20261116000200_commerce_core.sql:592-604`; the ledger writes at `:810` and `:1281` |

### For vendors

| Claim | Proof |
| --- | --- |
| You set the commission | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139` |
| A product is yours to price. The commission is one field on the product form, and the marketplace card states it. | `supabase/migrations/20261114000100_catalog.sql:138-139`; `components/affiliate/marketplace-card.tsx:28-36` |
| Commission from 5% to 80% | `lib/site-config.ts:57-60`; `supabase/migrations/20261114000100_catalog.sql:138-139` |
| You choose it per product, and every card in the marketplace shows it. | `components/affiliate/marketplace-card.tsx:28-36` |
| You decide who promotes | `supabase/migrations/20261114000100_catalog.sql:140-141` |
| Open to any affiliate, approval required, or invite only, set per product. | `supabase/migrations/20261114000100_catalog.sql:140-141` (`affiliate_approval IN ('open','approval','invite')`) |
| The platform fee is 10% | `lib/site-config.ts:43` |
| It comes out of the sale price, along with any commission, before your balance is credited. | `supabase/migrations/20261116000200_commerce_core.sql:604` (`v_vendor := p_price_kobo - v_platform - v_affiliate`), `:810` |

### For affiliates

| Claim | Proof |
| --- | --- |
| Every link is measured | `lib/affiliate/definitions.ts:20-40`; `components/affiliate/analytics-panel.tsx` |
| Clicks, unique clicks, orders and commission, per link and per day, on the dashboard you sign in to. | `lib/affiliate/definitions.ts:20-40`; `components/affiliate/links-view.tsx` |
| A link, a QR code, and share buttons | `components/affiliate/qr-dialog.tsx:17`; `components/affiliate/share-links.tsx:21-47` |
| WhatsApp, X, Facebook and Telegram, opening with your link and the product title. | `components/affiliate/share-links.tsx:21-47` |
| Commission is held 7 days | `lib/site-config.ts:53`; `supabase/migrations/20261116000200_commerce_core.sql:1227-1234`, `:1281` |
| Counted from the day the order is paid, which leaves room for a refund. | `supabase/migrations/20261116000200_commerce_core.sql:1227-1234` (the hold is measured from `paid_at`, not from the end of the refund window) |
| Withdraw from ₦5,000 | `lib/site-config.ts:51`; `supabase/migrations/20261116000200_commerce_core.sql:645-647` |
| A 2% transfer fee, at least ₦50 and at most ₦2,000. Transfers are sent Monday to Friday. | `lib/site-config.ts:45-49`, `:62`; `supabase/migrations/20261116000200_commerce_core.sql:653-654`, `:660` |

### One example sale

| Claim | Proof |
| --- | --- |
| Where the money goes | `lib/pricing/fees.ts` (`computeSplit`), proven against the recorded SQL parity table in `lib/pricing/fees.test.ts` |
| A ₦5,000 product with the commission at 43%. Both are examples, and the split is the one the ledger uses. | `lib/pricing/rules.ts:79-93` (`DEFAULT_SCENARIO`: the withdrawal minimum and the middle of the commission range); `lib/pricing/fees.ts` |
| On a ₦5,000 sale the vendor keeps ₦2,350, the affiliate earns ₦2,150, and Affilova's fee is ₦500. | `lib/pricing/fees.ts` `computeSplit` on `DEFAULT_SCENARIO`; `lib/pricing/fees.test.ts` proves the three parts sum to the price |
| Commission comes out of the price rather than being added to it, so the three parts always add up to what the buyer paid. | `supabase/migrations/20261116000200_commerce_core.sql:604`; the property test in `lib/pricing/fees.test.ts` |
| Amounts are shown before any applicable taxes. | no tax rate exists in `lib/site-config.ts`; `orders.tax_kobo` is 0 unless a tax line is written (`supabase/migrations/20261116000200_commerce_core.sql:182`). Open owner decision, see the foot of this file |

### Built carefully

| Claim | Proof |
| --- | --- |
| Staff accounts need a second factor | `lib/identity/mfa.ts:6-30` (`staffAal2Failure` and the staff roles); applied in the admin layout and both action wrappers |
| An admin, finance or support account signs in with two-factor on the session. | `lib/identity/mfa.ts:27-30` (`STAFF_ROLES`) |
| Withdrawals need a code by email | `lib/payouts/step-up.ts:9-13`; `lib/payouts/actions.ts:569` |
| A code goes to the account owner before a withdrawal or a bank change. | `lib/payouts/step-up.ts:11` (`bank_change`, `withdrawal`); `lib/payouts/actions.ts:433`, `:569` |
| Download links expire | `lib/commerce/download.ts:22` (`DOWNLOAD_URL_SECONDS = 300`); `supabase/migrations/20261114000100_catalog.sql:144` (`max_downloads`) |
| A link is time-limited, and it stops at the download limit set on the product. | `lib/commerce/download.ts:22`, `:26-33` (`expired`, `download_limit`); `supabase/migrations/20261114000100_catalog.sql:144-145` |
| Products are reviewed and scanned | `supabase/migrations/20261115000100_malware_scanning.sql:39`; the review states in `supabase/migrations/20261114000100_catalog.sql` |
| A reviewer approves a product, and its file has to pass the security scan. | `supabase/migrations/20261115000100_malware_scanning.sql:39`, `:683-690` |
| A refund reverses the sale | `supabase/migrations/20261116000200_commerce_core.sql:1888-1912` |
| The ledger is written back and the commission comes off the affiliate's balance. | `supabase/migrations/20261116000200_commerce_core.sql:1906-1909` (a debit against the affiliate) |
| Sign-in is rate limited | `app/auth/actions.ts:50-52` (`signInIp` 10 per 10 minutes, `signInEmail` 5 per 10 minutes) |
| Repeated attempts from one address or one email address are slowed down. | `app/auth/actions.ts:50-52`, `:205-206` |

### The home FAQ

| Claim | Proof |
| --- | --- |
| What is Affilova? | `supabase/migrations/20261114000100_catalog.sql:130-145`; `supabase/migrations/20261116000200_commerce_core.sql:592-604` |
| A marketplace for digital products. A vendor lists a product and sets a commission; an affiliate shares a tracked link and earns that commission when the link leads to a paid order. | `supabase/migrations/20261114000100_catalog.sql:130-145`; `supabase/migrations/20261118000200_affiliate_tracking.sql`; `supabase/migrations/20261116000200_commerce_core.sql:592-604` |
| What does it cost? | `lib/site-config.ts:43` |
| Affilova keeps 10% of each sale price. The affiliate commission comes out of the same price, and the vendor keeps the rest. | `lib/site-config.ts:43`; `supabase/migrations/20261116000200_commerce_core.sql:592-604` |
| How do affiliates get paid? | `lib/site-config.ts:53`, `:51`, `:45-49`, `:62`; `supabase/migrations/20261116000200_commerce_core.sql:1234`, `:645-647`, `:653-654`, `:660` |
| Commission is held 7 days after the order is paid, then it moves to the available balance. A withdrawal starts at ₦5,000 and costs 2%, at least ₦50 and at most ₦2,000. Transfers are sent Monday to Friday. | `lib/site-config.ts:53`, `:51`, `:45-49`, `:62`; `supabase/migrations/20261116000200_commerce_core.sql:1234`, `:362-363`, `:645-647`, `:653-654`, `:660` |
| How does a vendor get paid? | `supabase/migrations/20261116000200_commerce_core.sql:604`, `:810`; `lib/site-config.ts:51`, `:45-49`, `:62` |
| Each paid order credits your balance with the price, less the platform fee and any commission. Withdrawals follow the same rule: from ₦5,000, a 2% transfer fee with a ₦50 floor and a ₦2,000 cap, sent Monday to Friday. | `supabase/migrations/20261116000200_commerce_core.sql:604`, `:810`, `:645-647`, `:653-654`, `:660`; `lib/site-config.ts:51`, `:45-49`, `:62` |
| What happens on a refund? | `lib/site-config.ts:55`; `supabase/migrations/20261116000200_commerce_core.sql:1688-1689`, `:1859-1861`, `:1921-1925`, `:1906-1909` |
| Inside the product's refund window, which is at least 24 hours, the refund is approved automatically. The buyer is refunded in full, the download is revoked, and the commission is taken back from the affiliate's balance. | `lib/site-config.ts:55`; `supabase/migrations/20261114000100_catalog.sql:142-143`; `supabase/migrations/20261116000200_commerce_core.sql:1688-1689`, `:1859-1861`, `:1921-1925`, `:1906-1909` |
| Is my money safe at checkout? | `lib/commerce/actions.ts:13`; `components/commerce/purchase-card.tsx` |
| Card details are entered on Paystack's page, not on Affilova. Affilova starts the payment and reads the result, and the checkout form asks only for an email address and a name. | `components/commerce/purchase-card.tsx` (an email field, a name field and a Turnstile token); `lib/commerce/checkout.ts:337` returns Paystack's `authorization_url` |
| Who can sell? | `supabase/migrations/20261112000100_foundation.sql:123-131`; `supabase/migrations/20261113000100_roles_onboarding.sql:89-96`; `supabase/migrations/20261114000100_catalog.sql:130-145` |
| An account with a confirmed email address. You add a business name and a store address, then submit a product for review. Products are digital: each one carries a file the buyer downloads. | `supabase/migrations/20261112000100_foundation.sql:123-131`; `supabase/migrations/20261113000100_roles_onboarding.sql:89-96`; `supabase/migrations/20261114000100_catalog.sql:144` |
| How do I start? | `supabase/migrations/20261113000100_roles_onboarding.sql:89-96`; `supabase/migrations/20261118000200_affiliate_tracking.sql` |
| Create an account. To sell, set up your store and add a product. To promote, choose a username and take a product from the marketplace. | `supabase/migrations/20261113000100_roles_onboarding.sql:89-96`; `supabase/migrations/20261118000200_affiliate_tracking.sql`; `components/affiliate/marketplace-browser.tsx` |

### The closing band

| Claim | Proof |
| --- | --- |
| Start with one product | no new claim: the closing band repeats the fee and the split stated above |
| Set the price and the commission, and the split is the one on this page. | `lib/site-config.ts:43`, `:57-60`; `supabase/migrations/20261116000200_commerce_core.sql:592-604` |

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
