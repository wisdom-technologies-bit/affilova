import type { Metadata } from "next"
import Link from "next/link"

import {
  ArrowRight,
  Bank,
  ChartLine,
  Coins,
  CursorClick,
  Hourglass,
  LinkSimple,
  MagnifyingGlass,
  QrCode,
  ShareNetwork,
  ShoppingBag,
  User,
  Users,
} from "@/components/ds/icons"
import { ClosingBand } from "@/components/public/closing-band"
import { FaqAccordion } from "@/components/public/faq-accordion"
import { ProductFrame } from "@/components/public/product-frame"
import { PublicHero } from "@/components/public/public-hero"
import { PublicSection } from "@/components/public/public-section"
import { PublicShell } from "@/components/public/public-shell"
import { StepItem, TintCard } from "@/components/public/tint-card"
import { formatNaira } from "@/lib/catalog/money"
import { AFFILIATE_FAQ } from "@/lib/public/faq"
import { faqPageJsonLd, jsonLdScript } from "@/lib/public/structured-data"
import { computeSplit, computeWithdrawalFee } from "@/lib/pricing/fees"
import { DEFAULT_SCENARIO, PRICING_RULES } from "@/lib/pricing/rules"
import { publicPageMetadata } from "@/lib/public/metadata"
import {
  COMMISSION_HOLD_DAYS,
  COMMISSION_RANGE_PERCENT,
  MIN_WITHDRAWAL_NAIRA,
  PAYOUT_DAYS_TEXT,
  WITHDRAWAL_FEE,
  formatNairaWhole,
} from "@/lib/site-config"

// For affiliates.
//
// The page a person reads before promoting anything. The worked example is
// computed by lib/pricing/fees.ts from the same constants the fees page prints,
// and it is labelled an example in the sentence that carries the number: an
// earnings figure on a page like this is read as a promise unless it is written
// as arithmetic.
//
// No income claim, no "earn up to", no count of affiliates and no testimonial.

export async function generateMetadata(): Promise<Metadata> {
  return publicPageMetadata({
    path: "/for-affiliates",
    title: "For affiliates | Affilova",
    description: `Promote a digital product on Affilova and earn the commission the vendor set, from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%. Commission is held ${COMMISSION_HOLD_DAYS} days and withdrawals start at ${formatNairaWhole(MIN_WITHDRAWAL_NAIRA)}.`,
    ogDescription: `Earn the commission the vendor sets, keep track of every click, and withdraw from ${formatNairaWhole(MIN_WITHDRAWAL_NAIRA)}.`,
  })
}

const STEPS = [
  {
    icon: User,
    title: "Create your account",
    body: "Sign up, then set up an affiliate profile with a username and where you promote.",
  },
  {
    icon: MagnifyingGlass,
    title: "Browse the marketplace",
    body: "Every live product is listed with its price and the commission it pays.",
  },
  {
    icon: LinkSimple,
    title: "Get a link",
    body: "A product that is open to any affiliate gives you a link straight away. On one that needs approval, you apply and the vendor decides.",
  },
  {
    icon: ShareNetwork,
    title: "Share it",
    body: "Copy the link, download its QR code, or send it to WhatsApp, X, Facebook or Telegram from the link row.",
  },
  {
    icon: CursorClick,
    title: "See what it brings",
    body: "Clicks, unique clicks, orders and commission, per link and per day.",
  },
  {
    icon: Bank,
    title: "Withdraw",
    body: `When commission clears the ${COMMISSION_HOLD_DAYS}-day hold, request a withdrawal from ${formatNairaWhole(MIN_WITHDRAWAL_NAIRA)}.`,
  },
]

const VISIBLE = [
  {
    tone: "green" as const,
    icon: CursorClick,
    title: "Clicks and unique clicks",
    facts: [
      "Every visit through one of your links.",
      "A click is unique when the same visitor has not been counted in the previous 30 minutes.",
    ],
  },
  {
    tone: "blue" as const,
    icon: ShoppingBag,
    title: "Orders and conversion",
    facts: [
      "Paid orders attributed to one of your links.",
      "Conversion is orders divided by unique clicks.",
    ],
  },
  {
    tone: "violet" as const,
    icon: Coins,
    title: "Commission",
    facts: [
      "What you earned in the range you chose.",
      "Pending balance is still inside the hold; available balance has cleared it.",
    ],
  },
  {
    tone: "amber" as const,
    icon: LinkSimple,
    title: "Per-link statistics",
    facts: [
      "Each link has its own clicks, unique clicks, orders and commission.",
      "A link can carry a label, so you can tell which place it came from.",
    ],
  },
  {
    tone: "rose" as const,
    icon: QrCode,
    title: "A QR code",
    facts: ["Every link has one, ready to download and print."],
  },
  {
    tone: "neutral" as const,
    icon: ShareNetwork,
    title: "Share buttons",
    facts: ["WhatsApp, X, Facebook and Telegram, each opening with your link and the product title."],
  },
]

const EXAMPLE_PRICE_KOBO = DEFAULT_SCENARIO.priceNaira * 100
const EXAMPLE_COMMISSION_BPS = DEFAULT_SCENARIO.commissionPercent * 100
const EXAMPLE_SPLIT = computeSplit(EXAMPLE_PRICE_KOBO, {
  platformFeeBps: PRICING_RULES.platformFeeBps,
  commissionBps: EXAMPLE_COMMISSION_BPS,
  hasAffiliate: true,
})
const EXAMPLE_WITHDRAWAL = computeWithdrawalFee(
  PRICING_RULES.withdrawal.minimumKobo,
  PRICING_RULES.withdrawal,
)
const EXAMPLE_WITHDRAWAL_FEE = EXAMPLE_WITHDRAWAL.ok ? EXAMPLE_WITHDRAWAL.feeKobo : 0

export default function ForAffiliatesPage() {
  return (
    <PublicShell currentPath="/for-affiliates">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(AFFILIATE_FAQ)) }}
      />

      <PublicHero
        eyebrow="For affiliates"
        title="Earn commission on products you recommend"
        support={
          <>
            Find a product in the marketplace, share your link, and keep the commission the vendor
            set on every sale it brings in.
          </>
        }
        primary={{ label: "Start promoting", href: "/sign-up" }}
        secondary={{ label: "See the fees", href: "/pricing" }}
        photos={[
          { src: "/images/photography/auth-main.jpg", width: 800, height: 1200 },
          { src: "/images/photography/phone-in-hand.jpg", width: 1200, height: 1200 },
        ]}
      />

      {/* How promoting works */}
      <PublicSection
        id="how-promoting-works"
        eyebrow="The flow"
        heading="How promoting works"
        description="Six steps from an account to a withdrawal."
      >
        <ol className="grid gap-8 md:grid-cols-2 lg:grid-cols-3 lg:gap-x-8 lg:gap-y-10">
          {STEPS.map((step, index) => (
            <StepItem key={step.title} number={index + 1} icon={step.icon} title={step.title}>
              {step.body}
            </StepItem>
          ))}
        </ol>
      </PublicSection>

      {/* What you can see */}
      <PublicSection
        id="what-you-can-see"
        tone="subtle"
        eyebrow="Your numbers"
        heading="What you can see"
        description="Six views of the same traffic, so a link that works and a link that does not are easy to tell apart."
      >
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {VISIBLE.map((item) => (
            <TintCard
              key={item.title}
              tone={item.tone}
              icon={item.icon}
              title={item.title}
              facts={item.facts}
            />
          ))}
        </div>
      </PublicSection>

      {/* The product */}
      <PublicSection
        id="the-product"
        eyebrow="Inside the product"
        heading="The affiliate overview"
        description="Clicks, orders and commission for the range you choose, with the products that brought them."
      >
        <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <ProductFrame
              src="/images/product/affiliate-overview.webp"
              width={1440}
              height={900}
              alt="The affiliate overview on Affilova, with example data: clicks, unique clicks, orders, conversion rate, commission earned, the pending and available balance, a clicks per day chart, and the top products."
            />
          </div>
          <div className="lg:col-span-5">
            <h3 className="text-h3 text-foreground">The marketplace, with the numbers you need</h3>
            <p className="mt-2 text-dense text-text-muted">
              Each card states the price, the commission and whether the product is open to any
              affiliate, needs approval, or is invite only.
            </p>
            <ProductFrame
              className="mt-6"
              src="/images/product/marketplace-cards.webp"
              width={960}
              height={640}
              alt="Marketplace cards on Affilova, with example data: each product with its cover, price, commission and the affiliate access it allows."
            />
          </div>
        </div>
      </PublicSection>

      {/* The worked example */}
      <PublicSection
        id="example"
        tone="subtle"
        eyebrow="Arithmetic"
        heading="What one sale pays"
        description={`A product that costs ${formatNaira(EXAMPLE_PRICE_KOBO)}, with the commission set to ${DEFAULT_SCENARIO.commissionPercent}%, the middle of the ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}% range a vendor may choose from.`}
      >
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-border bg-background p-6 shadow-card lg:p-8">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-tint-amber-bg px-3 py-1 text-caption font-medium text-tint-amber-fg">
                Example
              </p>
              <p className="mt-4 text-h2 text-foreground">
                You earn {formatNaira(EXAMPLE_SPLIT.affiliateCommissionKobo)} per sale before the
                withdrawal fee.
              </p>
              <table className="mt-6 w-full border-collapse text-dense">
                <caption className="sr-only">One example sale, split three ways.</caption>
                <tbody>
                  <tr className="border-b border-border">
                    <th scope="row" className="py-2 text-left font-normal text-text-muted">
                      Price the buyer pays
                    </th>
                    <td className="py-2 text-right tabular text-foreground">
                      {formatNaira(EXAMPLE_PRICE_KOBO)}
                    </td>
                  </tr>
                  <tr className="border-b border-border">
                    <th scope="row" className="py-2 text-left font-normal text-text-muted">
                      Affiliate commission
                    </th>
                    <td className="py-2 text-right tabular font-medium text-foreground">
                      {formatNaira(EXAMPLE_SPLIT.affiliateCommissionKobo)}
                    </td>
                  </tr>
                  <tr className="border-b border-border">
                    <th scope="row" className="py-2 text-left font-normal text-text-muted">
                      Affilova fee
                    </th>
                    <td className="py-2 text-right tabular text-foreground">
                      {formatNaira(EXAMPLE_SPLIT.platformFeeKobo)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-2 text-left font-normal text-text-muted">
                      Vendor keeps
                    </th>
                    <td className="py-2 text-right tabular text-foreground">
                      {formatNaira(EXAMPLE_SPLIT.vendorNetKobo)}
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-4 text-caption text-text-muted">
                Example, not a forecast. What you earn depends on how many people buy through your
                links.{" "}
                <Link
                  href="/earnings-disclaimer"
                  className="focus-ring rounded-sm underline underline-offset-2 hover:text-foreground"
                >
                  Read the earnings disclaimer
                </Link>
                .
              </p>
            </div>
          </div>

          <div className="lg:col-span-5">
            <h3 className="text-h3 text-foreground">Hold and payout</h3>
            <ul className="mt-4 space-y-4">
              <li className="flex gap-3">
                <Hourglass aria-hidden="true" size="md" className="mt-0.5 shrink-0 text-text-subtle" />
                <p className="text-dense text-text-muted">
                  Commission is held for {COMMISSION_HOLD_DAYS} days after the order is paid. During
                  that time it is in your pending balance, not your available one.
                </p>
              </li>
              <li className="flex gap-3">
                <Bank aria-hidden="true" size="md" className="mt-0.5 shrink-0 text-text-subtle" />
                <p className="text-dense text-text-muted">
                  Withdrawals start at {formatNairaWhole(MIN_WITHDRAWAL_NAIRA)} and cost{" "}
                  {WITHDRAWAL_FEE.percent}%, at least {formatNairaWhole(WITHDRAWAL_FEE.minNaira)} and at
                  most {formatNairaWhole(WITHDRAWAL_FEE.capNaira)}. On the minimum that is{" "}
                  {formatNaira(EXAMPLE_WITHDRAWAL_FEE)}.
                </p>
              </li>
              <li className="flex gap-3">
                <ChartLine aria-hidden="true" size="md" className="mt-0.5 shrink-0 text-text-subtle" />
                <p className="text-dense text-text-muted">
                  Transfers are sent {PAYOUT_DAYS_TEXT} to the bank account you saved. A refund on an
                  order takes its commission back out of your balance.
                </p>
              </li>
            </ul>
            <Link
              href="/pricing#withdrawal-fee"
              className="focus-ring mt-6 inline-flex h-control-md items-center gap-2 rounded-control border border-border-control bg-background px-4 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted"
            >
              See every withdrawal fee
              <ArrowRight aria-hidden="true" size="sm" />
            </Link>
          </div>
        </div>
      </PublicSection>

      {/* FAQ */}
      <PublicSection
        id="faq"
        eyebrow="Questions"
        heading="Promoting, answered"
        description="Five questions an affiliate asks first."
      >
        <div className="max-w-3xl">
          <FaqAccordion items={AFFILIATE_FAQ} idPrefix="affiliate-faq" />
        </div>
        <p className="mt-6 flex items-start gap-2 text-dense text-text-muted">
          <Users aria-hidden="true" size="sm" className="mt-0.5 shrink-0 text-text-subtle" />
          One account can sell products and promote them. Each part is set up separately.
        </p>
      </PublicSection>

      <ClosingBand
        heading="Pick a product to promote"
        sentence="The marketplace lists the price and the commission on every product, so you can choose before you apply."
        primary={{ label: "Start promoting", href: "/sign-up" }}
        secondary={{ label: "Browse the marketplace", href: "/marketplace" }}
      />
    </PublicShell>
  )
}
