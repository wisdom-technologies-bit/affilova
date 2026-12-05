import type { ReactNode } from "react"

import { EMAIL_FONT_STACK, EMAIL_TEXT, EMAIL_TINTS, type EmailTint } from "@/lib/design/tokens"

// A status in one word, in a tint.
//
// The word is the signal and the colour is the second one: "Paid" and "Rejected"
// are read before the chip is seen, which is what a reader with a colour-blind
// eye or a monochrome client needs. A chip is a table cell rather than a span,
// because Outlook drops the background of an inline element.
//
// The dark-mode pair lives in emails/components/email-css.ts: `.em-tint-<tint>`
// sets the surface and `.em-tint-<tint>-ink` the word.

export interface ChipProps {
  tint: EmailTint
  children: ReactNode
}

export function Chip({ tint, children }: ChipProps) {
  const palette = EMAIL_TINTS[tint]

  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ borderCollapse: "separate" }}
    >
      <tbody>
        <tr>
          <td
            className={`em-tint-${tint}`}
            style={{
              backgroundColor: palette.surface,
              borderRadius: "999px",
              padding: "5px 12px 5px 13px",
            }}
          >
            <span
              className={`em-tint-${tint}-ink`}
              style={{
                fontFamily: EMAIL_FONT_STACK,
                fontSize: `${EMAIL_TEXT.micro}px`,
                lineHeight: "14px",
                fontWeight: 700,
                letterSpacing: "1.3px",
                textTransform: "uppercase" as const,
                color: palette.ink,
                whiteSpace: "nowrap" as const,
              }}
            >
              {children}
            </span>
          </td>
        </tr>
      </tbody>
    </table>
  )
}
