import { Img } from "@react-email/components"

import {
  EMAIL_COLOURS,
  EMAIL_FONT_STACK,
  EMAIL_HEADING_STACK,
  EMAIL_TEXT,
  emailRadiusPx,
} from "@/lib/design/tokens"

// The product a message is about: its cover, its title, its price.
//
// The cover is optional, and when there is none there is no image and no empty
// box: a grey rectangle where a picture should be is worse than a page with no
// picture. The image is a fixed 120x120 with a fixed height attribute, because
// Outlook will not size an image that has only a CSS width, and it is alt-texted
// with the product's own title so a client with images off still reads a row.
//
// The phone rule stacks the two cells: the cover above the title, not beside it.

export interface ProductRowProps {
  title: string
  /** Already formatted: "₦25,000". Omitted when the template shows it elsewhere. */
  price?: string
  /** An absolute JPEG URL, or null when the product has no cover. */
  coverUrl?: string | null
  /** What the price means: "Paid", "Sale amount", "Commission". */
  priceLabel?: string
}

const COVER = 120

export function ProductRow({ title, price, coverUrl, priceLabel }: ProductRowProps) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ width: "100%", borderCollapse: "collapse" }}
    >
      <tbody>
        <tr>
          {coverUrl === undefined || coverUrl === null || coverUrl === "" ? null : (
            <td
              width={COVER}
              valign="top"
              className="em-stack"
              style={{ width: COVER, paddingRight: "16px", verticalAlign: "top" }}
            >
              <Img
                src={coverUrl}
                alt={title}
                width={COVER}
                height={COVER}
                style={{
                  display: "block",
                  width: `${COVER}px`,
                  height: `${COVER}px`,
                  maxWidth: "100%",
                  borderRadius: `${emailRadiusPx("md")}px`,
                  border: 0,
                  outline: "none",
                  textDecoration: "none",
                }}
              />
            </td>
          )}
          <td valign="top" className="em-stack em-stack-gap" style={{ verticalAlign: "top" }}>
            <p
              className="em-ink"
              style={{
                margin: 0,
                fontFamily: EMAIL_HEADING_STACK,
                fontSize: `${EMAIL_TEXT.h3}px`,
                lineHeight: "23px",
                fontWeight: 700,
                color: EMAIL_COLOURS.ink,
                wordBreak: "break-word" as const,
              }}
            >
              {title}
            </p>
            {price === undefined ? null : (
              <p
                className="em-muted"
                style={{
                  margin: "6px 0 0",
                  fontFamily: EMAIL_FONT_STACK,
                  fontSize: `${EMAIL_TEXT.small}px`,
                  lineHeight: "19px",
                  color: EMAIL_COLOURS.muted,
                }}
              >
                {priceLabel === undefined ? null : `${priceLabel} `}
                <span className="em-ink" style={{ color: EMAIL_COLOURS.ink, fontWeight: 700 }}>
                  {price}
                </span>
              </p>
            )}
          </td>
        </tr>
      </tbody>
    </table>
  )
}
