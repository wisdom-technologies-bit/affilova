import {
  Divider,
  EmailLayout,
  InfoBox,
  Note,
  OrderSummary,
  Paragraph,
  PrimaryButton,
  ProductRow,
  Spacer,
} from "@/emails/components"
import { subjectWithTitle } from "@/emails/subject"
import type { BrandingUrls } from "@/emails/types"
import { formatLagosDateTime } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"

// Buyer: the receipt, with the link that opens the downloads.
//
// The page is laid out the way a receipt is printed: the product at the top, the
// one sentence that says what to do next, then the numbers on a white card with
// the total at the bottom of it. The link is the point of the message, so it is
// the one solid button and it is printed again underneath.
//
// The refund window is a number the caller passes in from the order itself, never
// a figure typed here: a template that hard-codes a policy will one day disagree
// with the policy page.

export interface PurchaseReceiptProps {
  orderNumber: string
  productTitle: string
  amountKobo: number
  /** ISO instant the payment settled. Shown in Lagos time. */
  paidAt: string
  /** Absolute, signed, personal to this order. */
  accessUrl: string
  refundWindowHours: number
  branding: BrandingUrls
  /**
   * The product's cover, as an absolute JPEG URL.
   *
   * Optional, and none of today's callers can supply it: the order summary the
   * job reads (lib/commerce/order-summary.ts) carries no image and that file is
   * out of scope for this change. When it is absent the row has no image and no
   * empty box.
   */
  coverUrl?: string | null
}

export function purchaseReceiptSubject(props: PurchaseReceiptProps): string {
  return subjectWithTitle("Your download is ready: ", props.productTitle)
}

export function PurchaseReceipt(props: PurchaseReceiptProps) {
  return (
    <EmailLayout
      branding={props.branding}
      category="Receipt"
      kicker="Receipt"
      heading="Your download is ready"
      previewText={`Order ${props.orderNumber} is paid. The link opens your files.`}
      reason="You are receiving this because you bought this product on Affilova."
      tone="paper"
    >
      <Note>
        Your file is ready. The link below opens it, and it keeps working for as long as the order
        stands.
      </Note>

      <Spacer height={20} />
      <ProductRow
        title={props.productTitle}
        coverUrl={props.coverUrl}
        price={formatNaira(props.amountKobo)}
        priceLabel="Paid"
      />

      <Divider kind="dots" space={6} />

      <OrderSummary
        title={`Order ${props.orderNumber}`}
        titleMono
        rows={[
          {
            label: "Paid on",
            value: `${formatLagosDateTime(props.paidAt)} (West Africa Time)`,
          },
          { label: "Total paid", value: formatNaira(props.amountKobo), emphasis: true },
        ]}
      />

      <Spacer height={22} />
      <PrimaryButton href={props.accessUrl} label="Open your downloads" />

      <Spacer height={22} />
      <InfoBox tint="blue" title="Refunds">
        Requests are accepted within {props.refundWindowHours} hours of purchase. The download page
        has the request form while the window is open.
      </InfoBox>

      <Spacer height={18} />
      <Paragraph tone="muted">
        Keep this email. It is the fastest way back to your files, and the link stops working when
        the order is refunded.
      </Paragraph>
    </EmailLayout>
  )
}

export const purchaseReceiptSample: PurchaseReceiptProps = {
  orderNumber: "AFV-2026-000142",
  productTitle: "Instagram Growth Playbook",
  amountKobo: 2_500_000,
  paidAt: "2026-11-18T10:00:00.000Z",
  accessUrl: "https://affilova.example/access/token.sig",
  refundWindowHours: 72,
  coverUrl: null,
  branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
}
