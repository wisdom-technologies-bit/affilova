import {
  EmailLayout,
  Figure,
  InfoBox,
  Note,
  OrderSummary,
  Paragraph,
  ProductRow,
  Spacer,
  TextLink,
} from "@/emails/components"
import { preheaderLine, subjectWithTitle } from "@/emails/subject"
import type { BrandingUrls } from "@/emails/types"
import { formatLagosDateTime } from "@/lib/catalog/format"
import { formatNaira } from "@/lib/catalog/money"

// Affiliate: a commission, earned by a link that led to a sale.
//
// The same shape as the vendor's message and the same privacy rule: the buyer is
// never named, and the commission is stated as held until a date rather than as
// money available. One difference, and it is deliberate: the product is shown
// because the affiliate may never have seen what they sold.

export interface AffiliateCommissionProps {
  orderNumber: string
  productTitle: string
  commissionKobo: number
  /** ISO instant the held commission becomes withdrawable. */
  heldUntil: string
  branding: BrandingUrls
  /** The product's cover, as an absolute JPEG URL. Optional: see the receipt. */
  coverUrl?: string | null
}

export function affiliateCommissionSubject(props: AffiliateCommissionProps): string {
  return subjectWithTitle("Commission earned: ", props.productTitle)
}

export function AffiliateCommission(props: AffiliateCommissionProps) {
  const available = `${formatLagosDateTime(props.heldUntil)} (West Africa Time)`

  return (
    <EmailLayout
      branding={props.branding}
      category="Commission"
      kicker="Commission"
      heading="Commission earned"
      previewText={preheaderLine(
        `${formatNaira(props.commissionKobo)} for ${props.productTitle}. `,
        `Held until ${available}.`,
      )}
      reason="You are receiving this because your affiliate link led to a sale on Affilova."
      tone="paper"
    >
      <Note placement="top">
        This commission is held until {available}. After that you can withdraw it.
      </Note>

      <Spacer height={22} />
      <Figure>{formatNaira(props.commissionKobo)}</Figure>
      <Spacer height={4} />
      <Paragraph tone="muted">Your commission on order {props.orderNumber}.</Paragraph>

      <Spacer height={14} />
      <ProductRow title={props.productTitle} coverUrl={props.coverUrl} />

      <Spacer height={22} />
      <OrderSummary
        title={`Order ${props.orderNumber}`}
        titleMono
        rows={[
          { label: "Commission", value: formatNaira(props.commissionKobo), emphasis: true },
          { label: "Available to withdraw", value: available },
        ]}
        footnote="The rate is the one on the product when the sale was made."
      />

      <Spacer height={20} />
      <InfoBox tint="blue" title="Privacy">
        The buyer&apos;s details are not included in this email. Every commission is listed on your
        affiliate dashboard.
      </InfoBox>

      <Spacer height={18} />
      <TextLink href={props.branding.siteUrl}>Open your commissions</TextLink>
    </EmailLayout>
  )
}

export const affiliateCommissionSample: AffiliateCommissionProps = {
  orderNumber: "AFV-2026-000142",
  productTitle: "Instagram Growth Playbook",
  commissionKobo: 500_000,
  heldUntil: "2026-11-25T10:00:00.000Z",
  coverUrl: null,
  branding: { siteUrl: "https://affiliates.affilova.example", contactUrl: "https://affilova.example/contact" },
}
