import { EmailLayout, InfoBox, OrderSummary, Paragraph, PrimaryButton } from "@/emails/components"
import type { BrandingUrls } from "@/emails/types"
import { formatNaira } from "@/lib/catalog/money"

// Staff: the daily reconciliation found something.
//
// One email per run date, to finance and admin only, whether the balance
// difference is not zero or the day left open items. It carries numbers and the
// day and nothing else: no reference lists, no buyer data. The detail is on the
// screen, where a person can close each item with a note.

export interface ReconciliationAlertProps {
  /** The Lagos day the run is for, written for a person: "3 December 2026". */
  dayLabel: string
  diffKobo: number | bigint
  transactionsChecked: number
  mismatches: number
  openItems: number
  /** The absolute address of the reconciliation screen on the admin host. */
  reconciliationUrl: string
  branding: BrandingUrls
}

export function reconciliationAlertSubject(
  props: Pick<ReconciliationAlertProps, "dayLabel" | "openItems">,
): string {
  return props.openItems > 0
    ? `Reconciliation for ${props.dayLabel} left ${props.openItems} item(s) open`
    : `Reconciliation for ${props.dayLabel} found a balance difference`
}

export function ReconciliationAlert(props: ReconciliationAlertProps) {
  const difference = BigInt(props.diffKobo)
  const zero = difference === BigInt(0)

  return (
    <EmailLayout
      branding={props.branding}
      heading="The daily reconciliation needs a person"
      previewText={`${props.dayLabel}: ${props.openItems} open item(s)`}
      reason="You are receiving this because your account has the finance or admin role."
    >
      <Paragraph>
        The run for <strong>{props.dayLabel}</strong> compared Paystack with our ledger and our
        orders. It flagged what it could not match. Nothing was changed automatically.
      </Paragraph>

      <OrderSummary
        rows={[
          { label: "Day", value: props.dayLabel },
          { label: "Balance difference", value: zero ? "None" : formatNaira(difference) },
          { label: "Transactions checked", value: String(props.transactionsChecked) },
          { label: "Mismatches found", value: String(props.mismatches) },
          { label: "Still open", value: String(props.openItems) },
        ]}
      />

      <InfoBox tone={zero ? "info" : "warning"} title={zero ? "The balance agrees" : "The balance does not agree"}>
        {zero
          ? "The two balances agree, so the open items are about individual transactions: a payment one side has and the other does not, an amount that differs, or a refund Paystack does not show."
          : "The two balances do not agree. A small difference is usually money in flight; a large one is a missed webhook or a transfer we did not write. Read the items before deciding anything."}
      </InfoBox>

      <PrimaryButton href={props.reconciliationUrl} label="Open the reconciliation screen" />

      <Paragraph>
        Each open item stays open until a person closes it with a note. One email is sent for each
        run date.
      </Paragraph>
    </EmailLayout>
  )
}

export const reconciliationAlertSample: ReconciliationAlertProps = {
  dayLabel: "3 December 2026",
  diffKobo: 125_000,
  transactionsChecked: 41,
  mismatches: 2,
  openItems: 2,
  reconciliationUrl: "https://admin.affilova.example/transactions?tab=reconciliation",
  branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
}
