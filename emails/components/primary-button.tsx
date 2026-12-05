import { Link } from "@react-email/components"

import { RawHtml, escapeHtml } from "@/emails/components/raw"
import {
  EMAIL_COLOURS,
  EMAIL_FONT_STACK,
  EMAIL_MUTED_INK,
  EMAIL_TEXT,
  emailRadiusPx,
} from "@/lib/design/tokens"

// The one action of a message.
//
// Bulletproof means three things here:
//
//   1. The button is a table cell with a background and an anchor with padding,
//      so a client that keeps backgrounds draws a button and a client that drops
//      them still shows a padded, clickable word.
//   2. Outlook does not draw CSS backgrounds on an anchor, so the same control is
//      written a second time as a VML roundrect inside `<!--[if mso]>`. That is
//      the only reason this component builds markup as a string: a conditional
//      comment cannot go through JSX.
// The table carries no `align`: that attribute maps to `float` in a browser, and
// a floated button makes the fallback sentence wrap up beside it instead of
// sitting under it. Outlook aligns the table left on its own.
//
//   3. The link is printed underneath as text. A client that mangles the button,
//      or a person reading the plain-text part, still has the address.
//
// Three tones, used the same way in every template: `solid` for the one action,
// `outline` for a secondary action, `arrow` for an optional "read more" link. A
// message has at most one solid button; a test asserts it.

export type ButtonTone = "solid" | "outline" | "arrow"

export interface PrimaryButtonProps {
  href: string
  label: string
  tone?: ButtonTone
  /** Print the URL under the button. Always true for a solid button. */
  fallback?: boolean
}

const HEIGHT = 46

function buttonMarkup({ href, label, tone }: { href: string; label: string; tone: ButtonTone }): string {
  const safeHref = escapeHtml(href)
  const safeLabel = escapeHtml(label)
  const width = Math.max(160, Math.round(label.length * 8.6) + 56)
  const radius = emailRadiusPx("md")

  const solid = tone === "solid"
  const background = solid ? EMAIL_COLOURS.brand : EMAIL_COLOURS.card
  const colour = solid ? EMAIL_COLOURS.onBrand : EMAIL_COLOURS.ink
  const border = solid ? EMAIL_COLOURS.brand : EMAIL_COLOURS.ink
  const arrow = tone === "arrow" ? " &rarr;" : ""

  return `
<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
  <tr>
    <td align="center" bgcolor="${background}" style="border-radius:${radius}px;background-color:${background};border:1px solid ${border};">
      <!--[if mso]>
      <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeHref}" style="height:${HEIGHT}px;v-text-anchor:middle;width:${width}px;" arcsize="14%" strokecolor="${border}" fillcolor="${background}">
        <w:anchorlock/>
        <center style="color:${colour};font-family:${EMAIL_FONT_STACK};font-size:15px;font-weight:700;">${safeLabel}</center>
      </v:roundrect>
      <![endif]-->
      <a href="${safeHref}" style="display:inline-block;padding:0 26px;line-height:${HEIGHT - 2}px;color:${colour};font-family:${EMAIL_FONT_STACK};font-size:15px;font-weight:700;text-decoration:none;border-radius:${radius}px;mso-hide:all;">${safeLabel}${arrow}</a>
    </td>
  </tr>
</table>`.trim()
}

export function PrimaryButton({ href, label, tone = "solid", fallback = true }: PrimaryButtonProps) {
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
          <td>
            <RawHtml html={buttonMarkup({ href, label, tone })} />
            {fallback ? (
              <p
                className="em-muted"
                style={{
                  margin: "14px 0 0",
                  fontFamily: EMAIL_FONT_STACK,
                  fontSize: "13px",
                  lineHeight: "20px",
                  color: EMAIL_MUTED_INK,
                }}
              >
                If the button does not work, copy this link into your browser:{" "}
                <Link
                  href={href}
                  className="em-link"
                  style={{ color: EMAIL_COLOURS.brand, textDecoration: "underline", wordBreak: "break-all" }}
                >
                  {href}
                </Link>
              </p>
            ) : null}
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/** The label size, exported so a template can space around the control. */
export const BUTTON_LABEL_SIZE = EMAIL_TEXT.body
