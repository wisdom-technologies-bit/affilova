import Link from "next/link"
import type { Metadata } from "next"

import { StackedShareBar } from "@/components/charts/stacked-share-bar"
import {
  Bank,
  CheckCircle,
  CreditCard,
  Lock,
  Megaphone,
  Package,
  Receipt,
  SealCheck,
  Shield,
  Storefront,
  Users,
  type IconComponent,
} from "@/components/ds/icons"
import { ClosingBand } from "@/components/public/closing-band"
import { FaqAccordion } from "@/components/public/faq-accordion"
import { HomeFacts, type HomeFact } from "@/components/public/home-facts"
import { HomeHero } from "@/components/public/home-hero"
import { HomeMarketplace } from "@/components/public/home-marketplace"
import { HomeSplit, type SplitBenefit } from "@/components/public/home-split"
import { HomeSteps, type HomeStep } from "@/components/public/home-steps"
import { PublicSection } from "@/components/public/public-section"
import { PublicShell } from "@/components/public/public-shell"
import { formatNaira } from "@/lib/catalog/money"
import { computeSplit } from "@/lib/pricing/fees"
import { DEFAULT_SCENARIO, PRICING_RULES } from "@/lib/pricing/rules"
import { HOME_FAQ } from "@/lib/public/faq"
import { publicPageMetadata } from "@/lib/public/metadata"
import {
  faqPageJsonLd,
  jsonLdScript,
  organizationJsonLd,
  webSiteJsonLd,
} from "@/lib/public/structured-data"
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

// The home page.
//
// It is the same depth as /pricing, /for-vendors and /for-affiliates: a hero
// with the product in it, a facts strip, four numbered steps, two split sections,
// the arithmetic of one sale, the live marketplace, six things that are built in,
// eight questions and a closing band. Every sentence describes something the code
// does today; docs/public-claims.md holds the file and line behind each one.
//
// It is a server component. The only client JavaScript on it is the phone menu,
// the FAQ accordion and the global loading indicator, which the shell already
// needs on every public page.
//
// `revalidate` is the marketplace strip's window: the products come from the
// same five-minute cache /marketplace reads, so the page is static and refreshes
// with it rather than on every request.

export const revalidate = 300

const PRICE = formatNairaWhole(DEFAULT_SCENARIO.priceNaira)
const WITHDRAWAL_MIN = formatNairaWhole(MIN_WITHDRAWAL_NAIRA)

/**
 * One sale, split by the same arithmetic the ledger uses.
 *
 * The scenario is lib/pricing/rules.ts's default: the price is the withdrawal
 * minimum, a real constant and a price inside the catalog's range, and the
 * commission is the middle of the range a vendor may choose from. Neither is a
 * claim about what a product costs or what an affiliate earns, which is why the
 * block says "Example" and links the earnings disclaimer.
 */
const EXAMPLE = computeSplit(DEFAULT_SCENARIO.priceNaira * 100, {
  platformFeeBps: PRICING_RULES.platformFeeBps,
  commissionBps: DEFAULT_SCENARIO.commissionPercent * 100,
  hasAffiliate: DEFAULT_SCENARIO.hasAffiliate,
})

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/",
    title: "Affilova: sell digital products with affiliates",
    description: `Vendors list a product and set the commission. Affiliates share a tracked link. Affilova keeps ${PLATFORM_FEE_PERCENT}% of each sale and the rest is split between the vendor and the affiliate.`,
    ogDescription: `A marketplace for digital products. Vendors set the commission, affiliates share a tracked link, and one sale is split three ways.`,
  })
}

const FACTS: readonly HomeFact[] = [
  {
    icon: CreditCard,
    title: "Payments by Paystack",
    detail: "Every checkout is a Paystack transaction, and an order is paid only when Paystack confirms it.",
    tone: "green",
  },
  {
    icon: Shield,
    title: "Files are scanned",
    detail: "A product file has to pass the security scan before a download is allowed.",
    tone: "blue",
  },
  {
    icon: Bank,
    title: `Payouts ${PAYOUT_DAYS_TEXT}`,
    detail: "Withdrawals go to the bank account you saved, with a transfer fee that has a floor and a cap.",
    tone: "violet",
  },
  {
    icon: Receipt,
    title: "A receipt for every order",
    detail: "The buyer gets a receipt by email, and the same receipt is in their account.",
    tone: "amber",
  },
]

const STEPS: readonly HomeStep[] = [
  {
    title: "A vendor lists a product",
    body: `Set the price and the commission it pays, from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}% of the sale. The product goes to review, and its file is scanned.`,
    crop: {
      src: "/images/product/merchant-products.webp",
      width: 960,
      height: 640,
      position: "left top",
      caption: "The products list on Affilova",
    },
  },
  {
    title: "An affiliate takes a link",
    body: "A product that is open to any affiliate gives a link straight away. One that needs approval goes to the vendor first. Each link carries the affiliate and the product.",
    crop: {
      src: "/images/product/marketplace-cards.webp",
      width: 960,
      height: 640,
      position: "center center",
      caption: "The marketplace on Affilova",
    },
  },
  {
    title: "A customer pays at checkout",
    body: "The buyer enters an email and pays on Paystack's checkout page. No account is needed to buy, and the download link goes to the email they entered.",
    crop: {
      src: "/images/product/merchant-overview.webp",
      width: 1440,
      height: 1971,
      position: "left top",
      caption: "The merchant overview on Affilova",
    },
  },
  {
    title: "The sale is split and recorded",
    body: `The moment the payment is confirmed, one sale becomes three: the affiliate's commission, Affilova's ${PLATFORM_FEE_PERCENT}% fee, and the vendor's share. Each part is written to the ledger.`,
    crop: {
      src: "/images/product/affiliate-overview.webp",
      width: 1440,
      height: 2263,
      position: "left top",
      caption: "The affiliate overview on Affilova",
    },
  },
]

const VENDOR_BENEFITS: readonly SplitBenefit[] = [
  {
    icon: Storefront,
    title: "You set the commission",
    fact: `Per product, from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%. The card in the marketplace states the rate it pays.`,
  },
  {
    icon: Users,
    title: "You choose who promotes it",
    fact: "Open to any affiliate, approval required, or invite only. With approval required, you accept or decline each request.",
  },
  {
    icon: Package,
    title: "You keep the rest of the price",
    fact: `The ${PLATFORM_FEE_PERCENT}% platform fee and the affiliate commission come out of the sale price, not on top of it.`,
  },
]

const AFFILIATE_BENEFITS: readonly SplitBenefit[] = [
  {
    icon: Megaphone,
    title: "One link per product",
    fact: "Every link has a QR code and share buttons for WhatsApp, X, Facebook and Telegram, and you can label a link to tell your places apart.",
  },
  {
    icon: CheckCircle,
    title: "Every click is counted",
    fact: "Clicks, unique clicks, paid orders and conversion are listed per link and per day, so you can see which one is working.",
  },
  {
    icon: Bank,
    title: `Commission clears after ${COMMISSION_HOLD_DAYS} days`,
    fact: `Then it moves to your available balance, and you withdraw from ${WITHDRAWAL_MIN} to the bank account you saved.`,
  },
]

const CARE_FACTS: readonly { icon: IconComponent; title: string; body: string }[] = [
  {
    icon: Lock,
    title: "Two-factor sign-in for staff",
    body: "A staff account cannot reach the admin area without a second factor, and the session is checked again on the way in.",
  },
  {
    icon: Receipt,
    title: "An emailed code for a withdrawal",
    body: "A withdrawal needs a code sent to the account's email before the transfer is released.",
  },
  {
    icon: Package,
    title: "Download links expire",
    body: "A download link has an expiry, and the product's own download limit applies to it.",
  },
  {
    icon: SealCheck,
    title: "Scanned and reviewed",
    body: "Every product file is scanned, and every product is reviewed before it appears in the marketplace.",
  },
  {
    icon: CreditCard,
    title: "Refunds reverse the record",
    body: "A refund is written back to the ledger, and the buyer's download stops working.",
  },
  {
    icon: Shield,
    title: "An unpaid order expires",
    body: "An order that is never paid expires on its own, so a checkout cannot sit there open.",
  },
]

export default function HomePage() {
  return (
    <PublicShell currentPath="/">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(organizationJsonLd()) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(webSiteJsonLd()) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(HOME_FAQ)) }}
      />

      <HomeHero
        eyebrow="Affiliate marketplace"
        title="Sell digital products. Pay affiliates when they sell."
        support="A vendor lists a product and sets the commission. An affiliate shares a tracked link. A customer pays, and the sale is split the moment it clears."
        primary={{ label: "I sell products", href: "/sign-up" }}
        secondary={{ label: "I promote products", href: "/sign-up" }}
        footnote={`Affilova keeps ${PLATFORM_FEE_PERCENT}% of each sale. The commission comes out of the same price.`}
        screenshot={{
          src: "/images/product/marketplace-cards.webp",
          width: 960,
          height: 640,
          alt: "The marketplace on Affilova, with example data: product cards showing the price, the vendor and the commission each product pays.",
        }}
        photo={{ src: "/images/photography/recording-studio.jpg", width: 1200, height: 792 }}
        chips={[
          { icon: "card", label: "Payments by Paystack" },
          { icon: "receipt", label: "A receipt with every order" },
        ]}
      />

      <HomeFacts facts={FACTS} />

      {/* How it works */}
      <PublicSection
        id="how-it-works"
        eyebrow="The flow"
        heading="Four steps from a product to a payout"
        description="The order the screens ask for them in. Nothing on this page happens automatically: each step is a decision somebody makes."
        className="section-rise"
      >
        <HomeSteps steps={STEPS} />
      </PublicSection>

      {/* Vendors */}
      <div className="section-rise">
        <HomeSplit
          id="for-vendors"
          tone="wash"
          eyebrow="If you sell"
          heading="List once, let affiliates bring the buyers"
          description="You publish the product, you set what it pays, and you decide who may promote it. The rest is the marketplace."
          benefits={VENDOR_BENEFITS}
          link={{ label: "See how selling works", href: "/for-vendors" }}
          photo={{ src: "/images/photography/shop-interior.jpg", width: 1200, height: 800 }}
          photoSide="left"
          frame="arch"
        />
      </div>

      {/* Affiliates */}
      <div className="section-rise">
        <HomeSplit
          id="for-affiliates"
          tone="page"
          eyebrow="If you promote"
          heading="Pick a product, share a link, watch the sales"
          description="Every live product states its price and the commission it pays before you take a link, so you can pick on the numbers."
          benefits={AFFILIATE_BENEFITS}
          link={{ label: "See how promoting works", href: "/for-affiliates" }}
          photo={{ src: "/images/photography/dashboard-promo.jpg", width: 1280, height: 720 }}
          photoSide="right"
          frame="rounded"
        />
      </div>

      {/* Where a sale goes */}
      <PublicSection
        id="where-a-sale-goes"
        tone="subtle"
        eyebrow="The arithmetic"
        heading="Where one sale goes"
        description={`One example: a ${PRICE} product with the commission at ${DEFAULT_SCENARIO.commissionPercent}%, which is the middle of the range a vendor can choose. It is an example, not a forecast.`}
        className="section-rise"
      >
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-border bg-background p-6 shadow-card lg:p-8">
              <StackedShareBar
                ariaLabel={`One ${PRICE} sale split three ways: ${formatNaira(EXAMPLE.vendorNetKobo)} to the vendor, ${formatNaira(EXAMPLE.affiliateCommissionKobo)} to the affiliate, ${formatNaira(EXAMPLE.platformFeeKobo)} to Affilova.`}
                parts={[
                  { label: "Vendor keeps", amountKobo: EXAMPLE.vendorNetKobo },
                  { label: "Affiliate commission", amountKobo: EXAMPLE.affiliateCommissionKobo },
                  { label: "Affilova fee", amountKobo: EXAMPLE.platformFeeKobo },
                ]}
              />
            </div>
          </div>

          <div className="lg:col-span-5">
            <ul className="space-y-4">
              <li>
                <p className="text-caption font-medium text-text-subtle">The buyer pays</p>
                <p className="tabular text-h2 text-foreground">{formatNaira(EXAMPLE.platformFeeKobo + EXAMPLE.affiliateCommissionKobo + EXAMPLE.vendorNetKobo)}</p>
              </li>
              <li>
                <p className="text-caption font-medium text-text-subtle">The affiliate earns</p>
                <p className="tabular text-h2 text-foreground">{formatNaira(EXAMPLE.affiliateCommissionKobo)}</p>
              </li>
              <li>
                <p className="text-caption font-medium text-text-subtle">Affilova keeps</p>
                <p className="tabular text-h2 text-foreground">{formatNaira(EXAMPLE.platformFeeKobo)}</p>
              </li>
              <li>
                <p className="text-caption font-medium text-text-subtle">The vendor keeps</p>
                <p className="tabular text-h2 text-foreground">{formatNaira(EXAMPLE.vendorNetKobo)}</p>
              </li>
            </ul>

            <p className="mt-6 text-dense text-text-muted">
              Commission is held for {COMMISSION_HOLD_DAYS} days after the order is paid. A withdrawal
              costs {WITHDRAWAL_FEE.percent}%, at least {formatNairaWhole(WITHDRAWAL_FEE.minNaira)} and at
              most {formatNairaWhole(WITHDRAWAL_FEE.capNaira)}.
            </p>

            <div className="mt-6 flex flex-wrap gap-4">
              <div>
              <Link
                href="/pricing#calculator"
                className="focus-ring inline-flex h-control-md items-center gap-2 rounded-sm text-dense font-medium text-brand-700 underline decoration-brand-500 decoration-2 underline-offset-4 transition-colors duration-150 hover:text-brand-600"
              >
                Try your own numbers
              </Link>
              </div>
              <div>
              <Link
                href="/earnings-disclaimer"
                className="focus-ring inline-flex h-control-md items-center rounded-sm text-dense text-text-muted underline underline-offset-4 transition-colors duration-150 hover:text-brand-700"
              >
                How to read an example
              </Link>
              </div>
            </div>
          </div>
        </div>
      </PublicSection>

      <HomeMarketplace />

      {/* Built carefully */}
      <PublicSection
        id="built-carefully"
        eyebrow="Built in"
        heading="Six things the product already does"
        description="Not a roadmap: each of these is in the code today, and each has a line in the register behind it."
        className="section-rise"
      >
        <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {CARE_FACTS.map((fact) => (
            <li key={fact.title} className="flex gap-4">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-muted text-foreground">
                <fact.icon aria-hidden="true" size="md" />
              </span>
              <div className="min-w-0">
                <h3 className="text-h3 text-foreground">{fact.title}</h3>
                <p className="mt-1 text-dense text-text-muted">{fact.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </PublicSection>

      {/* FAQ */}
      <PublicSection
        id="faq"
        tone="subtle"
        eyebrow="Questions"
        heading="What people ask before they start"
        description="Eight answers this page can give from the code, including the two that decide most people: what it costs and when the money arrives."
        className="section-rise"
      >
        <div className="max-w-3xl">
          <FaqAccordion items={HOME_FAQ} idPrefix="home-faq" />
        </div>
        <p className="mt-6 text-dense text-text-muted">
          A question this does not cover?{" "}
          <Link
            href="/contact"
            className="focus-ring rounded-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-600"
          >
            Send it to us
          </Link>
          . The pricing page has the fees in full, and every product's refund window is{" "}
          {MIN_REFUND_WINDOW_HOURS} hours or longer.
        </p>
      </PublicSection>

      <ClosingBand
        heading="Start with one product"
        sentence={`Set the price and the commission, and the ${PLATFORM_FEE_PERCENT}% fee is the only thing Affilova takes.`}
        primary={{ label: "Create an account", href: "/sign-up" }}
        secondary={{ label: "Browse the marketplace", href: "/marketplace" }}
        photo={{
          src: "/images/photography/recording-studio.jpg",
          width: 1200,
          height: 792,
          position: "object-right",
        }}
      />
    </PublicShell>
  )
}
