import { EmailLayout, InfoBox, OrderSummary, Paragraph, PrimaryButton } from "@/emails/components"
import type { BrandingUrls } from "@/emails/types"
import { formatNaira } from "@/lib/catalog/money"

// Staff: a dispute needs evidence, and the deadline is close or has passed.
//
// One template, three states, and the same rule as the VAT reminder: it says who
// it is for and why, it carries the order number and the amount and nothing
// about the buyer, and it links to the dispute on the admin host.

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
    return `Evidence for dispute ${props.orderNumber} is overdue`
  }

  if (props.state === "due_soon") {
    return `Evidence for dispute ${props.orderNumber} is due soon`
  }

  return `A dispute was opened on ${props.orderNumber}`
}

export function DisputeDeadline(props: DisputeDeadlineProps) {
  const overdue = props.state === "overdue"
  const dueSoon = props.state === "due_soon"

  return (
    <EmailLayout
      branding={props.branding}
      heading={overdue ? "A dispute deadline has passed" : "A dispute needs evidence"}
      previewText={`${props.orderNumber}: ${props.words}`}
      reason="You are receiving this because your account has the finance or admin role."
    >
      <Paragraph>
        {overdue
          ? "Paystack's evidence deadline for this dispute has passed. If evidence can still be submitted, do it now and record it on the dispute."
          : "A buyer has disputed a payment. Paystack needs our evidence before the deadline, and nothing is submitted automatically."}
      </Paragraph>

      <OrderSummary
        rows={[
          { label: "Order", value: props.orderNumber },
          { label: "Amount", value: formatNaira(props.amountKobo) },
          { label: "Deadline", value: props.dueDate },
        ]}
      />

      <InfoBox tone={overdue ? "danger" : dueSoon ? "warning" : "info"} title={props.words}>
        {overdue
          ? "The deadline has passed. Submit what you can, then mark the evidence submitted so nobody sends it twice."
          : "Open the dispute, add the evidence the order already proves (the payment, the delivery, the downloads), then send it to Paystack or record that you sent it there."}
      </InfoBox>

      <PrimaryButton href={props.disputeUrl} label="Open the dispute" />

      <Paragraph>
        This reminder is sent once for each dispute and each deadline state, to finance and admin
        accounts only.
      </Paragraph>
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
