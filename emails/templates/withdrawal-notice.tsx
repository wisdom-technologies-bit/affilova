import {
  Chip,
  EmailLayout,
  Figure,
  InfoBox,
  Note,
  OrderSummary,
  Paragraph,
  SecondaryText,
  Spacer,
} from "@/emails/components"
import type { BrandingUrls } from "@/emails/types"
import { formatNaira } from "@/lib/catalog/money"
import type { EmailTint } from "@/lib/design/tokens"
import { PAYOUT_DAYS_TEXT } from "@/lib/site-config"

// Payouts: the four things that can happen to a withdrawal.
//
// One template and four states, because the shape is the same: what happened, the
// amount that arrived or came back, and where the money is now. The subject, the
// heading, the chip's word and the chip's tint all change, so a person scanning an
// inbox knows which one arrived without opening it, and the word is the signal
// before the colour is.
//
// The account number is never in this message. The props do not carry it and this
// template does not ask for it.

export type WithdrawalNoticeStatus = "paid" | "failed" | "reversed" | "rejected"

export interface WithdrawalNoticeProps {
  status: WithdrawalNoticeStatus
  grossKobo: number | bigint
  feeKobo: number | bigint
  netKobo: number | bigint
  /** For a rejection: the reason written for the user. Escaped like any text. */
  reason?: string | null
  branding: BrandingUrls
}

interface NoticeCopy {
  subject: string
  heading: string
  /** The word in the chip. */
  chip: string
  tint: EmailTint
  lead: string
  closing: string
  boxTitle: string
  /** The line beside the subject: short enough to survive a narrow inbox list. */
  preheader: string
}

const COPY: Readonly<Record<WithdrawalNoticeStatus, NoticeCopy>> = {
  paid: {
    subject: "Your withdrawal was paid",
    heading: "Your withdrawal was paid",
    chip: "Paid",
    tint: "green",
    lead: "The transfer to your payout account has been sent.",
    closing: "How soon it shows in your account depends on your bank.",
    boxTitle: "Sent",
    preheader: "The transfer has been sent. Your bank decides how soon it shows.",
  },
  failed: {
    subject: "Your withdrawal did not go through",
    heading: "Your withdrawal did not go through",
    chip: "Failed",
    tint: "amber",
    lead: "The transfer could not be completed.",
    closing: "The full amount is back in your available balance. You can request it again.",
    boxTitle: "Back in your balance",
    preheader: "Nothing left. The full amount is back in your available balance.",
  },
  reversed: {
    subject: "Your withdrawal was reversed",
    heading: "Your withdrawal was reversed",
    chip: "Reversed",
    tint: "blue",
    lead: "The transfer was sent back before it reached your account.",
    closing: "The full amount is back in your available balance. You can request it again.",
    boxTitle: "Back in your balance",
    preheader: "Nothing left. The full amount is back in your available balance.",
  },
  rejected: {
    subject: "Your withdrawal was not approved",
    heading: "Your withdrawal was not approved",
    chip: "Rejected",
    tint: "rose",
    lead: "We reviewed this request and did not approve it.",
    closing: "The full amount is back in your available balance.",
    boxTitle: "Not approved",
    preheader: "Nothing left. The full amount is back in your available balance.",
  },
}

export function withdrawalNoticeSubject(status: WithdrawalNoticeStatus): string {
  return COPY[status].subject
}

export function WithdrawalNotice(props: WithdrawalNoticeProps) {
  const copy = COPY[props.status]
  const reason =
    props.status === "rejected" && props.reason !== null && props.reason !== undefined
      ? props.reason.trim()
      : ""

  return (
    <EmailLayout
      branding={props.branding}
      category="Payout"
      kicker="Payout"
      heading={copy.heading}
      previewText={copy.preheader}
      reason="You are receiving this because you requested a withdrawal from your Affilova balance."
      tone="paper"
    >
      <Chip tint={copy.tint}>{copy.chip}</Chip>

      <Spacer height={18} />
      <Figure>{formatNaira(props.netKobo)}</Figure>
      <Spacer height={4} />
      <Paragraph tone="muted">{copy.lead}</Paragraph>

      <Spacer height={16} />
      <OrderSummary
        rows={[
          { label: "Amount", value: formatNaira(props.grossKobo) },
          { label: "Fee", value: formatNaira(props.feeKobo) },
          { label: "You receive", value: formatNaira(props.netKobo), emphasis: true },
        ]}
      />

      <Spacer height={20} />
      <InfoBox tint={copy.tint} title={copy.boxTitle}>
        {reason === "" ? copy.closing : `Reason: ${reason}. ${copy.closing}`}
      </InfoBox>

      <Spacer height={18} />
      <Note placement="underline">
        Your account number is never included in our emails. Check the last four digits on your
        payout screen before you request the next one.
      </Note>

      <Spacer height={10} />
      <SecondaryText>
        Payouts are sent {PAYOUT_DAYS_TEXT}. A request made at the weekend goes out on the next
        working day.
      </SecondaryText>
    </EmailLayout>
  )
}

export const withdrawalNoticeSample: WithdrawalNoticeProps = {
  status: "paid",
  grossKobo: 500_000,
  feeKobo: 10_000,
  netKobo: 490_000,
  reason: null,
  branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
}

/** The four states, for the style guide: every one of them is a message. */
export const withdrawalNoticeSamples: readonly WithdrawalNoticeProps[] = [
  withdrawalNoticeSample,
  { ...withdrawalNoticeSample, status: "failed" },
  { ...withdrawalNoticeSample, status: "reversed" },
  {
    ...withdrawalNoticeSample,
    status: "rejected",
    reason: "The account name did not match the name on your Affilova account.",
  },
]
