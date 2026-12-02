import type { Metadata } from "next"
import Link from "next/link"

import {
  ArrowRight,
  Bank,
  ChartLine,
  CreditCard,
  CursorClick,
  Hourglass,
  Lock,
  Package,
  Percent,
  Receipt,
  SealCheck,
  Shield,
  Storefront,
  Users,
} from "@/components/ds/icons"
import { ClosingBand } from "@/components/public/closing-band"
import { FaqAccordion } from "@/components/public/faq-accordion"
import { ProductFrame } from "@/components/public/product-frame"
import { PublicHero } from "@/components/public/public-hero"
import { PublicSection } from "@/components/public/public-section"
import { PublicShell } from "@/components/public/public-shell"
import { StepItem, TintCard } from "@/components/public/tint-card"
import { VENDOR_FAQ } from "@/lib/public/faq"
import { faqPageJsonLd, jsonLdScript } from "@/lib/public/structured-data"
import { publicPageMetadata } from "@/lib/public/metadata"
import {
  COMMISSION_RANGE_PERCENT,
  MIN_REFUND_WINDOW_HOURS,
  PAYOUT_DAYS_TEXT,
  PLATFORM_FEE_PERCENT,
} from "@/lib/site-config"

// For vendors.
//
// The page a person reads before opening a store. It describes the flow that
// exists today, in the order the screens ask for it, and it shows the product
// rather than a drawing of it: one screenshot of the merchant overview, taken
// from the review harness with fixture data and captioned as an example.
//
// Everything in "What is built in" is in the register in docs/public-claims.md
// with the file and line that proves it. Nothing from Phase 2 or 3 is on this
// page: no bulk upload, no store themes, no API keys, no team accounts.

export async function generateMetadata(): Promise<Metadata> {
  return publicPageMetadata({
    path: "/for-vendors",
    title: "For vendors | Affilova",
    description: `Sell a digital product on Affilova and let affiliates promote it. Affilova keeps ${PLATFORM_FEE_PERCENT}% of each sale and you set the commission from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%.`,
    ogDescription: `List a digital product, set the commission and let affiliates bring the buyers. The platform fee is ${PLATFORM_FEE_PERCENT}%.`,
  })
}

const STEPS = [
  {
    icon: Users,
    title: "Create your account",
    body: "Sign up with an email address and confirm it. One account can sell and promote.",
  },
  {
    icon: Storefront,
    title: "Set up your store",
    body: "Add a business name and a store address. The address becomes your public store link, and it cannot be changed afterwards.",
  },
  {
    icon: Package,
    title: "Add a product",
    body: "A title, a description, a category, a price, an image, the file the buyer receives, a commission and a refund window.",
  },
  {
    icon: SealCheck,
    title: "Submit it for review",
    body: "A reviewer approves it, and the file has to pass the security scan. Then you approve affiliates, or switch on automatic approval.",
  },
]

const CONTROLS = [
  {
    tone: "green" as const,
    icon: Percent,
    title: "The commission",
    fact: `You choose it per product, anywhere from ${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%.`,
  },
  {
    tone: "blue" as const,
    icon: Users,
    title: "Who may promote it",
    fact: "Open to any affiliate, approval required, or invite only, set per product.",
  },
  {
    tone: "amber" as const,
    icon: Hourglass,
    title: "The refund window",
    fact: `At least ${MIN_REFUND_WINDOW_HOURS} hours, chosen from the options on the product form.`,
  },
  {
    tone: "violet" as const,
    icon: Storefront,
    title: "Your store page",
    fact: "One page at your own address, listing every product you have published.",
  },
  {
    tone: "rose" as const,
    icon: Package,
    title: "Your product page",
    fact: "Title, description, image, price and the commission an affiliate would earn.",
  },
]

const BUILT_IN = [
  {
    icon: Lock,
    title: "Signed download links",
    body: "A buyer's download is a signed link that expires in five minutes, and it is never logged.",
  },
  {
    icon: Shield,
    title: "Files are scanned",
    body: "A product cannot go live, and a buyer cannot download it, until its file has been scanned clean.",
  },
  {
    icon: Receipt,
    title: "Receipts",
    body: "Every paid order has a receipt a buyer can print or save as a PDF.",
  },
  {
    icon: CreditCard,
    title: "Checkout through Paystack",
    body: "Payment is taken by Paystack at checkout. A buyer needs an email address, not an account.",
  },
  {
    icon: CursorClick,
    title: "Sales and refunds",
    body: "Each sale, its split and every refund request are on one screen.",
  },
  {
    icon: ChartLine,
    title: "Analytics",
    body: "Gross sales per day, where the money went, and the days that brought orders.",
  },
]

export default function ForVendorsPage() {
  return (
    <PublicShell currentPath="/for-vendors">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPageJsonLd(VENDOR_FAQ)) }}
      />

      <PublicHero
        eyebrow="For vendors"
        title="Sell your digital products with affiliates"
        support={
          <>
            Publish a product once and let affiliates bring the buyers. You set the commission and
            the refund window, and you decide who is allowed to promote it.
          </>
        }
        primary={{ label: "Start selling", href: "/sign-up" }}
        secondary={{ label: "See the fees", href: "/pricing" }}
        photos={[
          { src: "/images/photography/two-at-laptop.jpg", width: 1200, height: 800 },
          { src: "/images/photography/tablet-reading.jpg", width: 1200, height: 675 },
        ]}
      />

      {/* How selling works */}
      <PublicSection
        id="how-selling-works"
        eyebrow="The flow"
        heading="How selling works"
        description="Four steps, in the order the screens ask for them."
      >
        <ol className="grid gap-8 md:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          {STEPS.map((step, index) => (
            <StepItem key={step.title} number={index + 1} icon={step.icon} title={step.title}>
              {step.body}
            </StepItem>
          ))}
        </ol>
      </PublicSection>

      {/* What you control */}
      <PublicSection
        id="what-you-control"
        tone="subtle"
        eyebrow="Control"
        heading="What you control"
        description="Five settings that belong to you, not to the platform."
      >
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {CONTROLS.map((control) => (
            <TintCard
              key={control.title}
              tone={control.tone}
              icon={control.icon}
              title={control.title}
              facts={[control.fact]}
            />
          ))}
        </div>
      </PublicSection>

      {/* The product */}
      <PublicSection
        id="the-product"
        eyebrow="Inside the product"
        heading="The merchant overview"
        description="This is the screen a vendor opens first: what sold, what it earned, and where the rest of the money went."
      >
        <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-8">
            <ProductFrame
              src="/images/product/merchant-overview.webp"
              width={1440}
              height={900}
              alt="The merchant overview on Affilova, with example data: orders, gross sales, your earnings, the platform fee and the affiliate share for the last 30 days, a gross sales per day chart, where the money went, and the top products."
            />
          </div>
          <div className="lg:col-span-4">
            <h3 className="text-h3 text-foreground">Every number has a definition</h3>
            <p className="mt-2 text-dense text-text-muted">
              Gross sales, your earnings, the platform fee and the affiliate share are each defined
              on the screen, so a figure you query can be traced back to the orders behind it.
            </p>

            <ProductFrame
              className="mt-6"
              src="/images/product/merchant-products.webp"
              width={960}
              height={640}
              alt="The products list on Affilova, with example data: each product with its status, price, commission and the number of affiliates promoting it."
            />
          </div>
        </div>
      </PublicSection>

      {/* What is built in */}
      <PublicSection
        id="built-in"
        tone="subtle"
        eyebrow="Built in"
        heading="What is built in"
        description="Six things that work today, without an integration or an add-on."
      >
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {BUILT_IN.map((item) => (
            <div key={item.title} className="flex gap-4">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                <item.icon aria-hidden="true" size="md" />
              </span>
              <div>
                <h3 className="text-h3 text-foreground">{item.title}</h3>
                <p className="mt-1 text-dense text-text-muted">{item.body}</p>
              </div>
            </div>
          ))}
        </div>
      </PublicSection>

      {/* The fee */}
      <section className="bg-background py-12 lg:py-16">
        <div className="mx-auto w-full max-w-public px-6">
          <div className="flex flex-col gap-4 rounded-2xl border border-border bg-surface-subtle p-6 sm:flex-row sm:items-center sm:justify-between lg:p-8">
            <div className="flex items-center gap-4">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-tint-green-bg text-tint-green-fg">
                <Percent aria-hidden="true" size="lg" />
              </span>
              <div>
                <p className="text-h3 text-foreground">
                  Affilova keeps {PLATFORM_FEE_PERCENT}% of each sale.
                </p>
                <p className="mt-1 text-dense text-text-muted">
                  It comes out of the sale price, along with any affiliate commission. Payouts are
                  sent {PAYOUT_DAYS_TEXT}.
                </p>
              </div>
            </div>
            <Link
              href="/pricing#calculator"
              className="focus-ring inline-flex h-control-md shrink-0 items-center gap-2 rounded-control border border-border-control bg-background px-4 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted"
            >
              Work out a sale
              <ArrowRight aria-hidden="true" size="sm" />
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <PublicSection
        id="faq"
        eyebrow="Questions"
        heading="Selling, answered"
        description="Five questions a vendor asks first."
      >
        <div className="max-w-3xl">
          <FaqAccordion items={VENDOR_FAQ} idPrefix="vendor-faq" />
        </div>
        <p className="mt-6 flex items-start gap-2 text-dense text-text-muted">
          <Bank aria-hidden="true" size="sm" className="mt-0.5 shrink-0 text-text-subtle" />
          Payouts go to a bank account you save, {PAYOUT_DAYS_TEXT}.
        </p>
      </PublicSection>

      <ClosingBand
        heading="Put one product up"
        sentence="Set the price and the commission, submit it for review, and affiliates can start promoting it."
        primary={{ label: "Start selling", href: "/sign-up" }}
        secondary={{ label: "Read the pricing", href: "/pricing" }}
      />
    </PublicShell>
  )
}
