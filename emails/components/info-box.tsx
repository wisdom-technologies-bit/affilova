import type { ReactNode } from "react"

import { EMAIL_FONT_STACK, EMAIL_TEXT, EMAIL_TINTS, type EmailTint } from "@/lib/design/tokens"

// A quiet block that holds one thought: when the money arrives, what a status
// means, why a request was not approved.
//
// A tint from the token file, never an ad-hoc colour: the surface and the word on
// it are measured as a pair at 4.5:1 in light and in dark. The tint is the second
// signal and the words are the first, so a monochrome client loses nothing.
//
// The dark-mode pair is in emails/components/email-css.ts, on the same classes the
// chip uses.

export interface InfoBoxProps {
  tint?: EmailTint
  /** A small caps line above the sentence. */
  title?: string
  children: ReactNode
}

export function InfoBox({ tint = "green", title, children }: InfoBoxProps) {
  const palette = EMAIL_TINTS[tint]

  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      className={`em-tint-${tint}`}
      style={{
        width: "100%",
        borderCollapse: "collapse",
        backgroundColor: palette.surface,
        borderRadius: "8px",
      }}
    >
      <tbody>
        <tr>
          <td style={{ padding: "14px 16px" }}>
            {title === undefined ? null : (
              <p
                className={`em-tint-${tint}-ink`}
                style={{
                  margin: "0 0 6px",
                  fontFamily: EMAIL_FONT_STACK,
                  fontSize: `${EMAIL_TEXT.micro}px`,
                  lineHeight: "15px",
                  fontWeight: 700,
                  letterSpacing: "1.3px",
                  textTransform: "uppercase" as const,
                  color: palette.ink,
                }}
              >
                {title}
              </p>
            )}
            <p
              className={`em-tint-${tint}-ink`}
              style={{
                margin: 0,
                fontFamily: EMAIL_FONT_STACK,
                fontSize: "14px",
                lineHeight: "21px",
                color: palette.ink,
                wordBreak: "break-word" as const,
              }}
            >
              {children}
            </p>
          </td>
        </tr>
      </tbody>
    </table>
  )
}
