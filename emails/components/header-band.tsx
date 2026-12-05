import { Img } from "@react-email/components"

import { EMAIL_COLOURS, EMAIL_FONT_STACK, EMAIL_TEXT } from "@/lib/design/tokens"

// The band at the top of every message.
//
// A full-width deep green band, the white wordmark at its left edge, and the
// category of the message at its right in small caps. No centred logo: a centred
// logo above a centred card is the shape every template generator produces, and
// it is the first thing the owner recognised as machine-made.
//
// The wordmark is the white file, not the green one: the green logo is drawn for
// a light page and disappears on the band. Both are 720x237, so the rendered size
// keeps the aspect ratio and Outlook's table engine has a fixed box to place.

/** The white wordmark, as the public site serves it. */
export const EMAIL_LOGO_PATH = "/brand/email/affilova-logo-email-white.png"

/** The alt text. A logo with no words beside it is a broken image to a reader. */
export const EMAIL_LOGO_ALT = "Affilova"

/** The rendered width. The file is 720px wide, so this is drawn at ~5x for retina. */
export const EMAIL_LOGO_WIDTH = 136

/** The rendered height, from the file's own 720x237. */
export const EMAIL_LOGO_HEIGHT = 45

export interface HeaderBandProps {
  /** The absolute URL of the white wordmark. */
  logoUrl: string
  /** The category of the message, in words: "Purchase receipt". */
  tagline: string
}

export function HeaderBand({ logoUrl, tagline }: HeaderBandProps) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      className="em-band"
      style={{ width: "100%", backgroundColor: EMAIL_COLOURS.band, borderCollapse: "collapse" }}
    >
      <tbody>
        <tr>
          <td className="em-pad" style={{ padding: "22px 28px 20px" }}>
            <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0}>
              <tbody>
                <tr>
                  <td valign="middle" style={{ width: EMAIL_LOGO_WIDTH }}>
                    <Img
                      src={logoUrl}
                      alt={EMAIL_LOGO_ALT}
                      width={EMAIL_LOGO_WIDTH}
                      height={EMAIL_LOGO_HEIGHT}
                      style={{
                        display: "block",
                        width: `${EMAIL_LOGO_WIDTH}px`,
                        height: `${EMAIL_LOGO_HEIGHT}px`,
                        border: 0,
                        outline: "none",
                        textDecoration: "none",
                      }}
                    />
                  </td>
                  <td valign="middle" align="right" className="em-hide-sm">
                    <span
                      data-skip-in-text="true"
                      style={{
                        fontFamily: EMAIL_FONT_STACK,
                        fontSize: `${EMAIL_TEXT.micro}px`,
                        lineHeight: "14px",
                        fontWeight: 700,
                        letterSpacing: "1.8px",
                        textTransform: "uppercase" as const,
                        color: EMAIL_COLOURS.onBandMuted,
                      }}
                    >
                      {tagline}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  )
}
