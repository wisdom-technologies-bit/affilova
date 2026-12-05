import {
  Chip,
  Divider,
  EmailLayout,
  InfoBox,
  Note,
  OrderSummary,
  Paragraph,
  Spacer,
} from "@/emails/components"
import { preheaderLine, subjectWithTitle } from "@/emails/subject"
import type { BrandingUrls } from "@/emails/types"
import { formatNaira } from "@/lib/catalog/money"

// Buyer: the refund, once it has been issued.
//
// No apology theatre: no "we're sorry for any inconvenience", no exclamation, no
// paragraph about how much the buyer's business means. Three facts (what was
// refunded, that access has stopped, that the bank decides how long it takes) and
// one sentence for the case where the buyer did not ask for it.
//
// There is no button, because there is nothing to do: a refund needs no action
// from the person receiving the money.

export interface RefundNoticeProps {
  orderNumber: string
  productTitle: string
  amountKobo: number
  branding: BrandingUrls
}

export function refundNoticeSubject(props: RefundNoticeProps): string {
  return subjectWithTitle("Refund issued: ", props.productTitle)
}

export function RefundNotice(props: RefundNoticeProps) {
  return (
    <EmailLayout
      branding={props.branding}
      category="Receipt"
      kicker="Refund"
      heading="Your refund was issued"
      previewText={preheaderLine(
        `${formatNaira(props.amountKobo)} went back to the account you paid with.`,
      )}
      reason="You are receiving this because you bought this product on Affilova and it was refunded."
      tone="paper"
    >
      <Chip tint="amber">Refunded</Chip>

      <Spacer height={16} />
      <Note placement="underline">
        Downloads for this order have stopped. The link in your receipt no longer opens the files.
      </Note>

      <Spacer height={20} />
      <OrderSummary
        title={`Order ${props.orderNumber}`}
        titleMono
        rows={[
          { label: "Product", value: props.productTitle },
          { label: "Amount refunded", value: formatNaira(props.amountKobo), emphasis: true },
        ]}
      />

      <Spacer height={20} />
      <InfoBox tint="blue" title="When the money arrives">
        The money goes back to the account you paid with. How long it takes depends on that bank,
        not on us.
      </InfoBox>

      <Divider kind="accent-rule" space={18} />

      <Paragraph tone="muted">
        If you did not ask for this refund, reply to this email or use the contact page and we will
        look at it with you.
      </Paragraph>
    </EmailLayout>
  )
}

export const refundNoticeSample: RefundNoticeProps = {
  orderNumber: "AFV-2026-000142",
  productTitle: "Instagram Growth Playbook",
  amountKobo: 2_500_000,
  branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
}
