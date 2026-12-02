import type { Metadata } from "next"
import Link from "next/link"

import {
  Bank,
  CheckCircle,
  Clock,
  CreditCard,
  Hourglass,
  Megaphone,
  Receipt,
  ShoppingBag,
  Storefront,
  Users,
} from "@/components/ds/icons"
import { ClosingBand } from "@/components/public/closing-band"
import { FaqAccordion } from "@/components/public/faq-accordion"
import { FeeCalculator } from "@/components/public/fee-calculator"
import { PublicHero } from "@/components/public/public-hero"
import { PublicSection } from "@/components/public/public-section"
import { PublicShell } from "@/components/public/public-shell"
import { StepItem, TintCard } from "@/components/public/tint-card"
import { formatNaira } from "@/lib/catalog/money"
import { PRICING_FAQ } from "@/lib/public/faq"
import { faqPageJsonLd, jsonLdScript } from "@/lib/public/structured-data"
import { computeWithdrawalFee } from "@/lib/pricing/fees"
import { DEFAULT_SCENARIO, PRICING_RULES } from "@/lib/pricing/rules"
import { publicPageMetadata } from "@/lib/public/metadata"
import {
  COMMISSION_HOLD_DAYS,
  COMMISSION_RANGE_PERCENT,
  MIN_REFUND_WINDOW_HOURS,
  MIN_WITHDRAWAL_NAIRA,
  PAYOUT_DAYS_TEXT,
  PLATFORM_FEE_PERCENT,
  WITHDRAWAL_FEE,
  formatNairaWhole,
} from "@/lib/site-config"

// Pricing and fees.
//
// Every number on this page is read from lib/site-config.ts or computed by
// lib/pricing/fees.ts from those constants, and docs/public-claims.md holds the
// file and line behind every sentence. Two things the page deliberately does not
// say, because the code cannot prove them: who pays the payment processor's fee,
// and how VAT is applied. The page says "Amounts are shown before any applicable
// taxes." and leaves it there.
//
// The page is static. The calculator is a client island that reads a scenario
// from the query string after load, so ?price=... does not turn the page into a
// per-request render.

const PRICE_MIN = formatNairaWhole(PRICING_RULES.priceMinKobo / 100)
const PRICE_MAX = formatNairaWhole(PRICING_RULES.priceMaxKobo / 100)
const WITHDRAWAL_MIN = formatNairaWhole(MIN_WITHDRAWAL_NAIRA)
const WITHDRAWAL_FLOOR = formatNairaWhole(WITHDRAWAL_FEE.minNaira)
const WITHDRAWAL_CAP = formatNairaWhole(WITHDRAWAL_FEE.capNaira)

/**
 * The amounts the withdrawal table shows: the minimum, then three larger round
 * numbers, the last of which is high enough for the cap to apply. They are
 * examples, and every fee beside them is computed by lib/pricing/fees.ts rather
 * than typed.
 */
const WITHDRAWAL_EXAMPLES_NAIRA = [MIN_WITHDRAWAL_NAIRA, 25_000, 100_000, 250_000] as const

export async function generateMetadata(): Promise<Metadata> {
  return publicPageMetadata({
    path: "/pricing",
    title: "Pricing and fees | Affilova",
    description: `Affilova keeps ${PLATFORM_FEE_PERCENT}% of each sale. Vendors set the affiliate commission from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%, commission is held ${COMMISSION_HOLD_DAYS} days, and withdrawals start at ${WITHDRAWAL_MIN}.`,
    ogDescription: `The platform fee, the commission range, the ${COMMISSION_HOLD_DAYS}-day hold and the withdrawal fee, with a calculator.`,
  })
}

const TIMELINE = [
  {
    icon: ShoppingBag,
    title: "Sale",
    body: "A buyer pays at checkout through Paystack.",
  },
  {
    icon: Hourglass,
    title: "Refund window and hold",
    body: `A refund inside the product's window is approved automatically. Commission is held ${COMMISSION_HOLD_DAYS} days from payment either way.`,
  },
  {
    icon: CheckCircle,
    title: "Available balance",
    body: "When the hold ends, the commission moves to the balance you can withdraw.",
  },
  {
    icon: Bank,
    title: "Withdrawal request",
    body: `From ${WITHDRAWAL_MIN}, to a bank account you have saved.`,
  },
  {
    icon: CreditCard,
    title: "Paid to your bank account",
    body: `Transfers are sent ${PAYOUT_DAYS_TEXT}.`,
  },
]

export default function PricingPage() {
  return (
    <PublicShell currentPath="/pricing">
      <script
        type="application/ld+json"
        // The same strings the accordion renders, so the markup cannot drift
        // from the page. `<` is escaped by jsonLdScript.
        dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(PRICING_FAQ)) }}
      />

      <PublicHero
        eyebrow="Fees"
        title="What Affilova charges, in full"
        support={
          <>
            One platform fee on a sale, one commission the vendor sets, and one transfer fee when an
            affiliate withdraws. Each one is a percentage of an amount you can see.
          </>
        }
        primary={{ label: "Sell a product", href: "/sign-up" }}
        secondary={{ label: "Promote products", href: "/sign-up" }}
        photos={[
          { src: "/images/photography/creator-desk.jpg", width: 1200, height: 675 },
          { src: "/images/photography/auth-secondary.jpg", width: 640, height: 800 },
        ]}
        footnote={<>Amounts are shown before any applicable taxes.</>}
      />

      {/* Who pays what */}
      <PublicSection
        id="who-pays-what"
        eyebrow="The three parties"
        heading="Who pays what"
        description="A sale is split once, at the moment it is paid. Each part comes out of the sale price, so the parts always add up to the price."
      >
        <div className="grid gap-5 md:grid-cols-3">
          <TintCard
            tone="green"
            icon={Storefront}
            title="Vendors"
            facts={[
              `The platform fee is ${PLATFORM_FEE_PERCENT}% of each sale price.`,
              "Affiliate commission comes out of the same price, not on top of it.",
              `You set the commission per product, from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%.`,
            ]}
          />
          <TintCard
            tone="blue"
            icon={Megaphone}
            title="Affiliates"
            facts={[
              `You earn the commission the vendor set, from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%.`,
              `Commission is held ${COMMISSION_HOLD_DAYS} days after the order is paid.`,
              `Withdrawals cost ${WITHDRAWAL_FEE.percent}%, at least ${WITHDRAWAL_FLOOR} and at most ${WITHDRAWAL_CAP}.`,
            ]}
          />
          <TintCard
            tone="violet"
            icon={ShoppingBag}
            title="Customers"
            facts={[
              "Payment is taken at checkout through Paystack.",
              "No account is needed to buy. The download link goes to the email you enter.",
              "A product file has to pass the security scan before a download is allowed.",
            ]}
          />
        </div>
      </PublicSection>

      {/* The calculator */}
      <PublicSection
        id="calculator"
        tone="subtle"
        eyebrow="The calculator"
        heading="Work out a sale"
        description={`Enter a price between ${PRICE_MIN} and ${PRICE_MAX} and a commission inside the range. The arithmetic is the same as the ledger's, down to the kobo.`}
      >
        <FeeCalculator
          rules={PRICING_RULES}
          initial={{
            price: String(DEFAULT_SCENARIO.priceNaira),
            commission: String(DEFAULT_SCENARIO.commissionPercent),
            sales: String(DEFAULT_SCENARIO.sales),
            withdrawal: String(DEFAULT_SCENARIO.priceNaira),
            hasAffiliate: DEFAULT_SCENARIO.hasAffiliate,
          }}
        />
      </PublicSection>

      {/* When the money moves */}
      <PublicSection
        id="when-the-money-moves"
        eyebrow="Timing"
        heading="When the money moves"
        description="Five moments between a buyer paying and an affiliate's bank account being credited."
      >
        <ol className="grid gap-6 md:grid-cols-2 lg:grid-cols-5 lg:gap-4">
          {TIMELINE.map((step, index) => (
            <StepItem key={step.title} number={index + 1} icon={step.icon} title={step.title}>
              {step.body}
            </StepItem>
          ))}
        </ol>

        <p className="mt-8 flex items-start gap-2 text-small text-text-muted">
          <Clock aria-hidden="true" size="sm" className="mt-0.5 shrink-0 text-text-subtle" />
          A product's refund window is at least {MIN_REFUND_WINDOW_HOURS} hours. The vendor chooses
          the window when the product is created, and the hold above is separate from it.
        </p>
      </PublicSection>

      {/* The withdrawal fee table */}
      <PublicSection
        id="withdrawal-fee"
        tone="subtle"
        eyebrow="Withdrawals"
        heading="What each withdrawal costs"
        description={`A ${WITHDRAWAL_FEE.percent}% transfer fee, at least ${WITHDRAWAL_FLOOR} and never more than ${WITHDRAWAL_CAP}. These rows are computed, not typed.`}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-dense">
            <caption className="sr-only">
              The fee and the amount received for four example withdrawal amounts.
            </caption>
            <thead>
              <tr className="border-b border-border-strong text-left text-caption text-text-muted">
                <th scope="col" className="py-3 pr-4 font-medium">
                  You withdraw
                </th>
                <th scope="col" className="py-3 pr-4 text-right font-medium">
                  Transfer fee
                </th>
                <th scope="col" className="py-3 text-right font-medium">
                  Arrives in your bank account
                </th>
              </tr>
            </thead>
            <tbody>
              {WITHDRAWAL_EXAMPLES_NAIRA.map((amountNaira) => {
                const result = computeWithdrawalFee(amountNaira * 100, PRICING_RULES.withdrawal)

                return (
                  <tr key={amountNaira} className="border-b border-border last:border-0">
                    <th scope="row" className="py-3 pr-4 text-left font-normal text-foreground">
                      {formatNairaWhole(amountNaira)}
                    </th>
                    <td className="py-3 pr-4 text-right tabular text-foreground">
                      {result.ok ? formatNaira(result.feeKobo) : "Not allowed"}
                    </td>
                    <td className="py-3 text-right tabular font-medium text-foreground">
                      {result.ok ? formatNaira(result.netKobo) : "Not allowed"}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <p className="mt-4 text-small text-text-muted">
          The last row is above the point where {WITHDRAWAL_FEE.percent}% would pass {WITHDRAWAL_CAP},
          so the cap applies and the fee stops there.
        </p>
      </PublicSection>

      {/* Refunds */}
      <PublicSection
        id="refunds"
        eyebrow="Refunds"
        heading="Refunds and disputes"
        description="What happens to a sale that comes back."
      >
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-border bg-background p-6 shadow-card">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-tint-amber-bg text-tint-amber-fg">
              <Receipt aria-hidden="true" size="md" />
            </span>
            <h3 className="mt-4 text-h3 text-foreground">Inside the window</h3>
            <p className="mt-2 text-dense text-text-muted">
              A refund requested inside the product's window is approved automatically. The window
              is at least {MIN_REFUND_WINDOW_HOURS} hours and the vendor sets it. The buyer is
              refunded in full and the download is revoked.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-background p-6 shadow-card">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-tint-neutral-bg text-tint-neutral-fg">
              <Users aria-hidden="true" size="md" />
            </span>
            <h3 className="mt-4 text-h3 text-foreground">After the window</h3>
            <p className="mt-2 text-dense text-text-muted">
              The request goes to the vendor to decide. It is not refused automatically, and it is
              not approved automatically either.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-background p-6 shadow-card">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-tint-rose-bg text-tint-rose-fg">
              <Bank aria-hidden="true" size="md" />
            </span>
            <h3 className="mt-4 text-h3 text-foreground">The commission goes back</h3>
            <p className="mt-2 text-dense text-text-muted">
              A refund is written back to the ledger, and the commission on that order is taken back
              from the affiliate's balance with it. Refunds are for the full order amount.
            </p>
          </div>
        </div>
      </PublicSection>

      {/* FAQ */}
      <PublicSection
        id="faq"
        tone="subtle"
        eyebrow="Questions"
        heading="Fees, answered plainly"
        description="Eight questions this page can answer from the code."
      >
        <div className="max-w-3xl">
          <FaqAccordion items={PRICING_FAQ} idPrefix="pricing-faq" />
        </div>
        <p className="mt-6 text-dense text-text-muted">
          Something this page does not cover?{" "}
          <Link
            href="/contact"
            className="focus-ring rounded-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-600"
          >
            Send us the question
          </Link>
          .
        </p>
      </PublicSection>

      <ClosingBand
        heading="Start with one product"
        sentence="Set the price and the commission, and the split is the one on this page."
        primary={{ label: "Create an account", href: "/sign-up" }}
        secondary={{ label: "See how it works", href: "/how-it-works" }}
      />
    </PublicShell>
  )
}
