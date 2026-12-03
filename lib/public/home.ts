// Every sentence the home page says, in one place.
//
// The page is a composition of these arrays, and so is the test that guards it:
// tests/public-home.test.ts asserts that each claim below appears word for word
// in docs/public-claims.md, which is where the file and line behind it live. A
// sentence added here without a row in the register fails the build, which is
// the only way a marketing page stays true to the code it describes.
//
// The numbers are not here either. Each one is interpolated from
// lib/site-config.ts or computed by lib/pricing/fees.ts at render time, so
// changing a fee changes the page and the test that reads the same constant.
//
// This module is data, not markup: it holds no JSX and no component, so a test
// can import it without a renderer, and an icon is named by a string key that the
// server component resolves.

import { formatNaira } from "@/lib/catalog/money"
import { computeSplit } from "@/lib/pricing/fees"
import { DEFAULT_SCENARIO, PRICING_RULES } from "@/lib/pricing/rules"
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

import type { FaqItem } from "./faq"

const fee = `${PLATFORM_FEE_PERCENT}%`
const commissionRange = `${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%`
const withdrawalMinimum = formatNairaWhole(MIN_WITHDRAWAL_NAIRA)
const withdrawalFloor = formatNairaWhole(WITHDRAWAL_FEE.minNaira)
const withdrawalCap = formatNairaWhole(WITHDRAWAL_FEE.capNaira)

/** The icon keys the home page resolves. Named here so the copy stays data. */
export type HomeIcon =
  | "payments"
  | "scan"
  | "payout"
  | "receipt"
  | "commission"
  | "people"
  | "fee"
  | "link"
  | "hold"
  | "bank"
  | "twoFactor"
  | "emailCode"
  | "download"
  | "review"
  | "refund"
  | "rateLimit"

/** A sentence on the page, with the register row that proves it. */
export interface HomeClaim {
  text: string
  /** The line in docs/public-claims.md that carries this sentence. */
  proof: string
}

export const HOME_HERO = {
  eyebrow: "Vendors and affiliates",
  // Eight words. The second sentence is the whole product: commission is paid on
  // a sale, and only a paid order produces one (the split runs at payment).
  title: "Sell digital products. Pay affiliates when they sell.",
  support:
    "List a product, set the commission you will pay, and affiliates get a tracked link. Every sale is split at payment and written to one ledger.",
  primary: { label: "I sell products", href: "/sign-up" },
  secondary: { label: "I promote products", href: "/sign-up" },
  footnote: `The platform fee is ${fee} of each sale. Commission comes out of the same price, not on top of it.`,
  chips: ["Payments by Paystack", "Files must pass a scan"],
} as const

export interface HomeFact {
  icon: HomeIcon
  /** The one-line fact. */
  fact: string
  /** The second line, which says where it happens. */
  detail: string
}

export const HOME_FACTS: readonly HomeFact[] = [
  {
    icon: "payments",
    fact: "Payments by Paystack",
    detail: "Checkout takes card, bank, USSD or a bank transfer.",
  },
  {
    icon: "scan",
    fact: "Every file is scanned",
    detail: "A download is refused until the file passes the scan.",
  },
  {
    icon: "payout",
    fact: `Payouts ${PAYOUT_DAYS_TEXT}`,
    detail: "Transfers go to the bank account you saved.",
  },
  {
    icon: "receipt",
    fact: "A receipt for every order",
    detail: "Each paid order keeps one in the buyer's account.",
  },
]

export interface HomeStep {
  /** The numeral, as a two-character label. */
  number: string
  title: string
  body: string
  /** The screenshot crop beside the step, and which part of it to show. */
  shot: {
    src: string
    width: number
    height: number
    alt: string
  }
}

export const HOME_STEPS: readonly HomeStep[] = [
  {
    number: "01",
    title: "A vendor lists a product",
    body:
      "Title, description, price, the file the buyer downloads, the commission and the refund window. A reviewer approves it before it appears in the marketplace.",
    shot: {
      src: "/images/product/merchant-products.webp",
      width: 960,
      height: 640,
      alt: "The vendor product list, with a status beside each product.",
    },
  },
  {
    number: "02",
    title: "An affiliate takes a link",
    body:
      "An affiliate picks a product from the marketplace. On a product open to any affiliate the link is immediate; on one that needs approval, the vendor decides.",
    shot: {
      src: "/images/product/home-step-affiliate.webp",
      width: 1600,
      height: 1000,
      alt: "The affiliate overview: commission earned, then clicks and unique clicks by day.",
    },
  },
  {
    number: "03",
    title: "A customer pays at checkout",
    body:
      "The buyer enters an email address and pays on Paystack. No account is needed to buy, and the download link goes to that address.",
    shot: {
      src: "/images/product/marketplace-cards.webp",
      width: 960,
      height: 640,
      alt: "Marketplace cards, each with a price and the commission it pays.",
    },
  },
  {
    number: "04",
    title: "The sale is split and recorded",
    body:
      "At payment the price divides three ways: the affiliate's commission, the platform fee, and the rest to the vendor. Every part is written to the ledger.",
    shot: {
      src: "/images/product/home-step-split.webp",
      width: 880,
      height: 550,
      alt: "Where the money went: one bar split into the platform fee, the affiliate share and what the vendor keeps.",
    },
  },
]

export interface HomeBenefit {
  icon: HomeIcon
  title: string
  fact: string
}

export const HOME_VENDORS = {
  eyebrow: "For vendors",
  heading: "You set the commission",
  description:
    "A product is yours to price. The commission is one field on the product form, and the marketplace card states it.",
  benefits: [
    {
      icon: "commission",
      title: `Commission from ${commissionRange}`,
      fact: "You choose it per product, and every card in the marketplace shows it.",
    },
    {
      icon: "people",
      title: "You decide who promotes",
      fact: "Open to any affiliate, approval required, or invite only, set per product.",
    },
    {
      icon: "fee",
      title: `The platform fee is ${fee}`,
      fact: "It comes out of the sale price, along with any commission, before your balance is credited.",
    },
  ] as readonly HomeBenefit[],
  link: { label: "See how selling works", href: "/for-vendors" },
} as const

export const HOME_AFFILIATES = {
  eyebrow: "For affiliates",
  heading: "Every link is measured",
  description:
    "Clicks, unique clicks, orders and commission, per link and per day, on the dashboard you sign in to.",
  benefits: [
    {
      icon: "link",
      title: "A link, a QR code, and share buttons",
      fact: "WhatsApp, X, Facebook and Telegram, opening with your link and the product title.",
    },
    {
      icon: "hold",
      title: `Commission is held ${COMMISSION_HOLD_DAYS} days`,
      fact: "Counted from the day the order is paid, which leaves room for a refund.",
    },
    {
      icon: "bank",
      title: `Withdraw from ${withdrawalMinimum}`,
      fact: `A ${WITHDRAWAL_FEE.percent}% transfer fee, at least ${withdrawalFloor} and at most ${withdrawalCap}. Transfers are sent ${PAYOUT_DAYS_TEXT}.`,
    },
  ] as readonly HomeBenefit[],
  link: { label: "See how promoting works", href: "/for-affiliates" },
} as const

/**
 * One example sale, computed rather than typed.
 *
 * The price and the commission are DEFAULT_SCENARIO, the example the pricing
 * calculator opens on, and the three amounts come from computeSplit, which
 * lib/pricing/fees.test.ts proves against a recorded parity table from the
 * database function. The sentence, the bar and the share percentages therefore
 * cannot disagree with the ledger or with /pricing.
 *
 * It is labelled an example wherever it appears: a split of a chosen price is
 * arithmetic, not a forecast of what anybody earns.
 */
export function homeSaleExample() {
  const priceKobo = DEFAULT_SCENARIO.priceNaira * 100
  const split = computeSplit(priceKobo, {
    platformFeeBps: PRICING_RULES.platformFeeBps,
    commissionBps: DEFAULT_SCENARIO.commissionPercent * 100,
    hasAffiliate: DEFAULT_SCENARIO.hasAffiliate,
  })

  const price = formatNaira(priceKobo)
  const vendor = formatNaira(split.vendorNetKobo)
  const affiliate = formatNaira(split.affiliateCommissionKobo)
  const platform = formatNaira(split.platformFeeKobo)
  const commissionPercent = DEFAULT_SCENARIO.commissionPercent

  return {
    priceLabel: price,
    commissionPercent,
    vendorLabel: vendor,
    affiliateLabel: affiliate,
    platformLabel: platform,
    parts: [
      { label: "Vendor keeps", amountKobo: split.vendorNetKobo },
      { label: "Affiliate commission", amountKobo: split.affiliateCommissionKobo },
      { label: "Affilova fee", amountKobo: split.platformFeeKobo },
    ],
    description: `A ${price} product with the commission at ${commissionPercent}%. Both are examples, and the split is the one the ledger uses.`,
    sentence: `On a ${price} sale the vendor keeps ${vendor}, the affiliate earns ${affiliate}, and Affilova's fee is ${platform}.`,
    ariaLabel: `A ${price} sale split three ways: the vendor keeps ${vendor}, the affiliate earns ${affiliate}, and Affilova's fee is ${platform}.`,
  }
}

export const HOME_CAREFUL: readonly HomeBenefit[] = [
  {
    icon: "twoFactor",
    title: "Staff accounts need a second factor",
    fact: "An admin, finance or support account signs in with two-factor on the session.",
  },
  {
    icon: "emailCode",
    title: "Withdrawals need a code by email",
    fact: "A code goes to the account owner before a withdrawal or a bank change.",
  },
  {
    icon: "download",
    title: "Download links expire",
    fact: "A link is time-limited, and it stops at the download limit set on the product.",
  },
  {
    icon: "review",
    title: "Products are reviewed and scanned",
    fact: "A reviewer approves a product, and its file has to pass the security scan.",
  },
  {
    icon: "refund",
    title: "A refund reverses the sale",
    fact: "The ledger is written back and the commission comes off the affiliate's balance.",
  },
  {
    icon: "rateLimit",
    title: "Sign-in is rate limited",
    fact: "Repeated attempts from one address or one email address are slowed down.",
  },
]

export const HOME_FAQ: readonly FaqItem[] = [
  {
    question: "What is Affilova?",
    answer:
      "A marketplace for digital products. A vendor lists a product and sets a commission; an affiliate shares a tracked link and earns that commission when the link leads to a paid order.",
  },
  {
    question: "What does it cost?",
    answer: `Affilova keeps ${fee} of each sale price. The affiliate commission comes out of the same price, and the vendor keeps the rest.`,
  },
  {
    question: "How do affiliates get paid?",
    answer: `Commission is held ${COMMISSION_HOLD_DAYS} days after the order is paid, then it moves to the available balance. A withdrawal starts at ${withdrawalMinimum} and costs ${WITHDRAWAL_FEE.percent}%, at least ${withdrawalFloor} and at most ${withdrawalCap}. Transfers are sent ${PAYOUT_DAYS_TEXT}.`,
  },
  {
    question: "How does a vendor get paid?",
    answer: `Each paid order credits your balance with the price, less the platform fee and any commission. Withdrawals follow the same rule: from ${withdrawalMinimum}, a ${WITHDRAWAL_FEE.percent}% transfer fee with a ${withdrawalFloor} floor and a ${withdrawalCap} cap, sent ${PAYOUT_DAYS_TEXT}.`,
  },
  {
    question: "What happens on a refund?",
    answer: `Inside the product's refund window, which is at least ${MIN_REFUND_WINDOW_HOURS} hours, the refund is approved automatically. The buyer is refunded in full, the download is revoked, and the commission is taken back from the affiliate's balance.`,
  },
  {
    question: "Is my money safe at checkout?",
    answer:
      "Card details are entered on Paystack's page, not on Affilova. Affilova starts the payment and reads the result, and the checkout form asks only for an email address and a name.",
  },
  {
    question: "Who can sell?",
    answer:
      "An account with a confirmed email address. You add a business name and a store address, then submit a product for review. Products are digital: each one carries a file the buyer downloads.",
  },
  {
    question: "How do I start?",
    answer:
      "Create an account. To sell, set up your store and add a product. To promote, choose a username and take a product from the marketplace.",
  },
]

export const HOME_CLOSING = {
  heading: "Start with one product",
  sentence: "Set the price and the commission, and the split is the one on this page.",
  primary: { label: "Create an account", href: "/sign-up" },
  secondary: { label: "See the fees", href: "/pricing" },
} as const

/**
 * Every claim the page makes, as the sentence that renders, for the register
 * test. Kept as a flat list so the test does not have to know the page's shape.
 */
export function homeClaims(): HomeClaim[] {
  const claims: HomeClaim[] = [
    { text: HOME_HERO.title, proof: "hero title" },
    { text: HOME_HERO.support, proof: "hero support" },
    { text: HOME_HERO.footnote, proof: "hero footnote" },
  ]

  for (const fact of HOME_FACTS) {
    claims.push({ text: fact.fact, proof: "facts strip" })
    claims.push({ text: fact.detail, proof: "facts strip" })
  }

  for (const step of HOME_STEPS) {
    claims.push({ text: step.title, proof: "how it works" })
    claims.push({ text: step.body, proof: "how it works" })
  }

  for (const section of [HOME_VENDORS, HOME_AFFILIATES]) {
    claims.push({ text: section.heading, proof: section.eyebrow })
    claims.push({ text: section.description, proof: section.eyebrow })
    for (const benefit of section.benefits) {
      claims.push({ text: benefit.title, proof: section.eyebrow })
      claims.push({ text: benefit.fact, proof: section.eyebrow })
    }
  }

  const sale = homeSaleExample()

  claims.push({ text: "Where the money goes", proof: "one sale" })
  claims.push({ text: sale.description, proof: "one sale" })
  claims.push({ text: sale.sentence, proof: "one sale" })
  claims.push({
    text: "Commission comes out of the price rather than being added to it, so the three parts always add up to what the buyer paid.",
    proof: "one sale",
  })
  claims.push({ text: "Amounts are shown before any applicable taxes.", proof: "one sale" })

  for (const item of HOME_CAREFUL) {
    claims.push({ text: item.title, proof: "built carefully" })
    claims.push({ text: item.fact, proof: "built carefully" })
  }

  for (const item of HOME_FAQ) {
    claims.push({ text: item.question, proof: "FAQ" })
    claims.push({ text: item.answer, proof: "FAQ" })
  }

  claims.push({ text: HOME_CLOSING.heading, proof: "closing band" })
  claims.push({ text: HOME_CLOSING.sentence, proof: "closing band" })

  return claims
}
