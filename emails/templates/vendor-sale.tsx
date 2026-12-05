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

// Vendor: a sale.
//
// The amount the vendor keeps is the largest thing on the page, because that is
// the number they opened the message for; the sale price is a line under the
// product. The date the share becomes withdrawable is stated plainly in the note,
// not buried in a table.
//
// The buyer is never in this message: not an address, not a name, not an order of
// initials. A vendor sees their own money and nothing about the person who paid.

export interface VendorSaleProps {
  orderNumber: string
  productTitle: string
  amountKobo: number
  vendorNetKobo: number
  /** ISO instant the held amount becomes withdrawable. */
  heldUntil: string
  branding: BrandingUrls
  /** The product's cover, as an absolute JPEG URL. Optional: see the receipt. */
  coverUrl?: string | null
}

export function vendorSaleSubject(props: VendorSaleProps): string {
  return subjectWithTitle("A sale just landed: ", props.productTitle)
}

export function VendorSale(props: VendorSaleProps) {
  const available = `${formatLagosDateTime(props.heldUntil)} (West Africa Time)`

  return (
    <EmailLayout
      branding={props.branding}
      category="Sale"
      kicker="Sale"
      heading="A sale just landed"
      previewText={preheaderLine(
        `${formatNaira(props.vendorNetKobo)} is yours. `,
        `It can be withdrawn on ${available}.`,
      )}
      reason="You are receiving this because you sell on Affilova."
      tone="paper"
    >
      <Note placement="top">
        Your share is held until {available}. After that it can be withdrawn.
      </Note>

      <Spacer height={22} />
      <Figure>{formatNaira(props.vendorNetKobo)}</Figure>
      <Spacer height={4} />
      <Paragraph tone="muted">Your share of order {props.orderNumber}.</Paragraph>

      <Spacer height={14} />
      <ProductRow
        title={props.productTitle}
        coverUrl={props.coverUrl}
        price={formatNaira(props.amountKobo)}
        priceLabel="Sold for"
      />

      <Spacer height={22} />
      <OrderSummary
        title={`Order ${props.orderNumber}`}
        titleMono
        rows={[
          { label: "Sale amount", value: formatNaira(props.amountKobo) },
          { label: "Your share", value: formatNaira(props.vendorNetKobo), emphasis: true },
          { label: "Available to withdraw", value: available },
        ]}
      />

      <Spacer height={20} />
      <InfoBox tint="blue" title="Privacy">
        The buyer&apos;s details are not included in this email. Your balance and every sale are on
        your dashboard.
      </InfoBox>

      <Spacer height={18} />
      <TextLink href={props.branding.siteUrl}>Open your sales</TextLink>
    </EmailLayout>
  )
}

export const vendorSaleSample: VendorSaleProps = {
  orderNumber: "AFV-2026-000142",
  productTitle: "Instagram Growth Playbook",
  amountKobo: 2_500_000,
  vendorNetKobo: 2_000_000,
  heldUntil: "2026-11-25T10:00:00.000Z",
  coverUrl: null,
  branding: { siteUrl: "https://merchants.affilova.example", contactUrl: "https://affilova.example/contact" },
}
