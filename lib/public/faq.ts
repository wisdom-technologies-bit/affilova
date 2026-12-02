// The questions each public page answers, in one place.
//
// The accordion and the FAQPage structured data are built from the same array, so
// the text a person reads and the text a search engine reads cannot drift: the
// JSON-LD is generated from these strings rather than typed again beside them.
//
// Every answer is a statement about what the code does today. The register in
// docs/public-claims.md holds the file and line behind each one. A question whose
// answer could not be proven is not here.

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

export interface FaqItem {
  question: string
  answer: string
}

const fee = `${PLATFORM_FEE_PERCENT}%`
const commissionRange = `${COMMISSION_RANGE_PERCENT.min}% to ${COMMISSION_RANGE_PERCENT.max}%`
const withdrawalMinimum = formatNairaWhole(MIN_WITHDRAWAL_NAIRA)
const withdrawalFloor = formatNairaWhole(WITHDRAWAL_FEE.minNaira)
const withdrawalCap = formatNairaWhole(WITHDRAWAL_FEE.capNaira)

export const PRICING_FAQ: readonly FaqItem[] = [
  {
    question: "What does Affilova charge?",
    answer: `Affilova keeps ${fee} of the sale price. The affiliate commission comes out of the same price, so one sale is split three ways: the affiliate, Affilova and the vendor.`,
  },
  {
    question: "Who sets the affiliate commission?",
    answer: `The vendor, per product, anywhere from ${commissionRange}. The rate is set when the product is created, and every card in the marketplace states the commission it pays.`,
  },
  {
    question: "When does an affiliate get paid?",
    answer: `Commission is held for ${COMMISSION_HOLD_DAYS} days after the order is paid, to cover refunds. It then moves to the available balance, and a withdrawal can be requested from ${withdrawalMinimum}. Transfers are sent ${PAYOUT_DAYS_TEXT}.`,
  },
  {
    question: "What does a withdrawal cost?",
    answer: `A ${WITHDRAWAL_FEE.percent}% transfer fee, at least ${withdrawalFloor} and never more than ${withdrawalCap}. On the ${withdrawalMinimum} minimum the fee is ${formatNairaWhole((MIN_WITHDRAWAL_NAIRA * WITHDRAWAL_FEE.percent) / 100)}.`,
  },
  {
    question: "How long is the refund window?",
    answer: `Each product has a refund window of at least ${MIN_REFUND_WINDOW_HOURS} hours, set by the vendor. A refund requested inside the window is approved automatically. After it, the request goes to the vendor to decide.`,
  },
  {
    question: "What happens to commission when an order is refunded?",
    answer:
      "The refund is written back to the ledger, and the commission on that order is taken back from the affiliate's balance with it. Refunds are for the full order amount.",
  },
  {
    question: "Do these amounts include tax?",
    answer:
      "No. Amounts are shown before any applicable taxes. How tax is charged on a sale is still being decided, so this page does not state a rate.",
  },
  {
    question: "How should I read the calculator?",
    answer:
      "It applies the same arithmetic the ledger uses, on a price and commission you choose. The result is an example, not a forecast: what an affiliate earns depends on how many sales their links bring in.",
  },
]

export const VENDOR_FAQ: readonly FaqItem[] = [
  {
    question: "What can I sell?",
    answer:
      "Digital products. Each product carries a file that the buyer downloads after paying, up to the download limit you set on the product.",
  },
  {
    question: "What does Affilova charge me?",
    answer: `A ${fee} platform fee on each completed sale. It is taken out of the sale price, along with any affiliate commission, before your balance is credited.`,
  },
  {
    question: "Who decides the commission?",
    answer: `You do, for each product, from ${commissionRange}. A higher commission gives affiliates more reason to pick your product over another one.`,
  },
  {
    question: "Who is allowed to promote my product?",
    answer:
      "You choose per product: open to any affiliate, approval required, or invite only. With approval required, an affiliate applies and you accept or decline.",
  },
  {
    question: "What happens after I submit a product?",
    answer:
      "It goes to review. Once it is approved it appears in the marketplace, and its file has to pass the security scan before the product can go live.",
  },
]

export const AFFILIATE_FAQ: readonly FaqItem[] = [
  {
    question: "How do I start promoting a product?",
    answer:
      "Set up an affiliate profile with a username, then browse the marketplace. On a product that is open to any affiliate you get a link straight away; on one that needs approval you apply and wait for the vendor.",
  },
  {
    question: "Where do I share my link?",
    answer:
      "Anywhere. Each link has a QR code and buttons for WhatsApp, X, Facebook and Telegram, and you can label a link so you can tell which place it came from.",
  },
  {
    question: "When is my commission available?",
    answer: `Commission is held for ${COMMISSION_HOLD_DAYS} days after the order is paid. Until then it sits in your pending balance; after that it is available to withdraw.`,
  },
  {
    question: "When can I withdraw, and what does it cost?",
    answer: `From ${withdrawalMinimum}, with a ${WITHDRAWAL_FEE.percent}% transfer fee that is at least ${withdrawalFloor} and capped at ${withdrawalCap}. Transfers are sent ${PAYOUT_DAYS_TEXT} to the bank account you saved.`,
  },
  {
    question: "What do the numbers on my dashboard mean?",
    answer:
      "Clicks counts visits through your links. Unique clicks counts a different visitor, not the same one twice in 30 minutes. Orders counts paid orders attributed to you, and conversion rate is orders divided by unique clicks.",
  },
]
