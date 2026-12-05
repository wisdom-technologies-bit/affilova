import type { ReactNode } from "react"

import { EMAIL_COLOURS, EMAIL_HEADING_STACK, EMAIL_TEXT } from "@/lib/design/tokens"

// The number the message is about: what a sale earned, what a commission came to.
//
// Set in the heading face at 34px, tight, left aligned, with the rest of the
// message built around it. It is the one place a template is allowed to shout, and
// only because the reader opened the message for this figure.

export interface FigureProps {
  children: ReactNode
}

export function Figure({ children }: FigureProps) {
  return (
    <p
      className="em-ink em-figure"
      style={{
        margin: 0,
        fontFamily: EMAIL_HEADING_STACK,
        fontSize: `${EMAIL_TEXT.figure}px`,
        lineHeight: "40px",
        fontWeight: 700,
        letterSpacing: "-0.6px",
        color: EMAIL_COLOURS.ink,
      }}
    >
      {children}
    </p>
  )
}
