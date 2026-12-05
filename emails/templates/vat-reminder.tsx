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

// Staff: the VAT return reminder.
//
// Dense and scannable, not a page: the period, the date and the amount as a table
// of three rows, then one button to the screen that does the work. It goes to
// finance and admin accounts only, once per month per reminder, and it says so: a
// message that arrives without an explanation is a message somebody reports as
// spam.

export type VatReminderKind = "due_soon" | "overdue"

export interface VatReminderProps {
  /** The month the return is for, already written for a person: "September 2026". */
  periodLabel: string
  /** The day it is due, already written in Lagos time. */
  dueDate: string
  netPayableKobo: number | bigint
  reminder: VatReminderKind
  /** The absolute address of the VAT screen on the admin host. */
  vatUrl: string
  branding: BrandingUrls
}

export function vatReminderSubject(
  props: Pick<VatReminderProps, "periodLabel" | "dueDate" | "reminder">,
): string {
  return props.reminder === "overdue"
    ? subjectLine("VAT for ", props.periodLabel, " is overdue")
    : subjectLine("VAT for ", props.periodLabel, " is due on ", props.dueDate)
}

export function VatReminder(props: VatReminderProps) {
  const overdue = props.reminder === "overdue"

  return (
    <EmailLayout
      branding={props.branding}
      category="Finance"
      kicker="Finance"
      heading={overdue ? "A VAT return is overdue" : "A VAT return is due soon"}
      previewText={preheaderLine(
        props.periodLabel,
        ": ",
        formatNaira(props.netPayableKobo),
        " due ",
        props.dueDate,
        ".",
      )}
      reason="You are receiving this because your account has the finance or admin role."
      tone="surface"
    >
      <Chip tint={overdue ? "rose" : "amber"}>{overdue ? "Overdue" : "Due soon"}</Chip>

      <Spacer height={18} />
      <KeyFacts
        rows={[
          { label: "Period", value: props.periodLabel },
          { label: "Due date", value: props.dueDate },
          { label: "Net payable", value: formatNaira(props.netPayableKobo) },
        ]}
      />

      <Spacer height={18} />
      <Paragraph tone="body">
        {overdue
          ? "The due date has passed. File and pay as soon as you can, then record the payment reference on the VAT screen."
          : "Export the month from the VAT screen, file it with the tax authority, pay, then record the payment reference."}
      </Paragraph>

      <Spacer height={6} />
      <PrimaryButton href={props.vatUrl} label="Open the VAT screen" />

      <Divider kind="hairline" space={18} />
      <SecondaryText>
        Sent to finance and admin accounts only, once for each month and each reminder.
      </SecondaryText>
    </EmailLayout>
  )
}

export const vatReminderSample: VatReminderProps = {
  periodLabel: "September 2026",
  dueDate: "21 October 2026",
  netPayableKobo: 4_875_000,
  reminder: "due_soon",
  vatUrl: "https://admin.affilova.example/vat/2026-09",
  branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
}

export const vatReminderOverdueSample: VatReminderProps = {
  ...vatReminderSample,
  reminder: "overdue",
}
