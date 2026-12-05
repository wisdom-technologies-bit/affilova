import {
  Chip,
  Divider,
  EmailLayout,
  InfoBox,
  KeyFacts,
  Paragraph,
  PrimaryButton,
  SecondaryText,
  Spacer,
} from "@/emails/components"
import { preheaderLine, subjectLine } from "@/emails/subject"
import type { BrandingUrls } from "@/emails/types"
import { formatNaira } from "@/lib/catalog/money"

// Staff: a dispute needs evidence, and the deadline is close or has passed.
//
// One template, three states, and the same rule as the VAT reminder: it says who
// it is for and why, it carries the order number, the amount and the deadline, and
// nothing about the buyer, and it links to the dispute on the admin host.
//
// The state's own words ("Due in 2 days") are the chip, because the screen already
// words it that way and a staff member should not have to translate between the
// screen and the email.

export type DisputeDeadlineState = "open" | "due_soon" | "overdue"

export interface DisputeDeadlineProps {
  /** The state the deadline is in, from lib/disputes/deadline.ts. */
  state: DisputeDeadlineState
  orderNumber: string
  amountKobo: number | bigint
  /** The deadline, already written in Lagos time. */
  dueDate: string
  /** The same words the chip uses on the screen: "Due in 2 days". */
  words: string
  /** The absolute address of the dispute on the admin host. */
  disputeUrl: string
  branding: BrandingUrls
}

export function disputeDeadlineSubject(
  props: Pick<DisputeDeadlineProps, "state" | "orderNumber" | "words">,
): string {
  if (props.state === "overdue") {
    return subjectLine("Evidence for ", props.orderNumber, " is overdue")
  }

  if (props.state === "due_soon") {
    return subjectLine("Evidence for ", props.orderNumber, " is due soon")
  }

  return subjectLine("A dispute was opened on ", props.orderNumber)
}

export function DisputeDeadline(props: DisputeDeadlineProps) {
  const overdue = props.state === "overdue"
  const dueSoon = props.state === "due_soon"

  return (
    <EmailLayout
      branding={props.branding}
      category="Finance"
      kicker="Finance"
      heading={overdue ? "A dispute deadline has passed" : "A dispute needs evidence"}
      previewText={preheaderLine(props.orderNumber, ": ", props.words, ".")}
      reason="You are receiving this because your account has the finance or admin role."
      tone="surface"
    >
      <Chip tint={overdue ? "rose" : dueSoon ? "amber" : "blue"}>{props.words}</Chip>

      <Spacer height={18} />
      <KeyFacts
        rows={[
          { label: "Order", value: props.orderNumber, mono: true },
          { label: "Amount", value: formatNaira(props.amountKobo) },
          { label: "Deadline", value: props.dueDate },
        ]}
      />

      <Spacer height={18} />
      <Paragraph>
        {overdue
          ? "Paystack's evidence deadline for this dispute has passed. If evidence can still be submitted, do it now and record it on the dispute."
          : "A buyer has disputed a payment. Paystack needs our evidence before the deadline, and nothing is submitted automatically."}
      </Paragraph>

      <Spacer height={6} />
      <InfoBox tint={overdue ? "rose" : dueSoon ? "amber" : "blue"} title="What to send">
        {overdue
          ? "Submit what you can, then mark the evidence submitted so nobody sends it twice."
          : "The payment, the delivery and the downloads. Open the dispute, attach what the order already proves, then send it to Paystack or record that you sent it there."}
      </InfoBox>

      <Spacer height={20} />
      <PrimaryButton href={props.disputeUrl} label="Open the dispute" />

      <Divider kind="hairline" space={18} />
      <SecondaryText>
        Sent once for each dispute and each deadline state, to finance and admin accounts only.
      </SecondaryText>
    </EmailLayout>
  )
}

export const disputeDeadlineSample: DisputeDeadlineProps = {
  state: "due_soon",
  orderNumber: "AFV-2026-0042",
  amountKobo: 1_250_000,
  dueDate: "6 December 2026, 09:30 (Lagos)",
  words: "Due in 2 days",
  disputeUrl: "https://admin.affilova.example/transactions/disputes/11111111-1111-4111-8111-111111111111",
  branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
}

export const disputeDeadlineOverdueSample: DisputeDeadlineProps = {
  ...disputeDeadlineSample,
  state: "overdue",
  words: "Overdue by 1 day",
}
