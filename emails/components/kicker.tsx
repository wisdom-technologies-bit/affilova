import type { ReactNode } from "react"

import { EMAIL_COLOURS, EMAIL_FONT_STACK, EMAIL_TEXT } from "@/lib/design/tokens"

// The word above the headline: the category, set small, spaced and in accent ink.
//
// It is the same word as the band's tagline, on purpose: a reader who scans the
// inbox sees "Receipt" next to the subject, and the message repeats it as the
// first thing in the body. Accent ink is 7.4:1 on paper, so it is read and not
// squinted at, and it is the only place a small green word appears.

export interface KickerProps {
  children: ReactNode
}

export function Kicker({ children }: KickerProps) {
  return (
    <p
      className="em-kicker"
      data-skip-in-text="true"
      style={{
        margin: 0,
        fontFamily: EMAIL_FONT_STACK,
        fontSize: `${EMAIL_TEXT.micro}px`,
        lineHeight: "15px",
        fontWeight: 700,
        letterSpacing: "1.6px",
        textTransform: "uppercase" as const,
        color: EMAIL_COLOURS.accentInk,
      }}
    >
      {children}
    </p>
  )
}
