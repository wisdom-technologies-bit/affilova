import type { ReactNode } from "react"

import { EMAIL_COLOURS, EMAIL_HEADING_STACK, EMAIL_TEXT } from "@/lib/design/tokens"

// The one heading of a message: an h1, left aligned, sentence case, specific.
//
// It is set in the serif stack, which is the whole editorial decision in one
// line: a headline in Georgia beside body text in the reader's own sans reads as
// a page someone wrote, and it costs no download because every client already has
// it. The size is 29px, tight, and it wraps rather than overflowing: a long
// product title is a vendor's string and it must not push the layout sideways.

export interface HeadlineProps {
  children: ReactNode
}

export function Headline({ children }: HeadlineProps) {
  return (
    <h1
      className="em-ink em-h1"
      style={{
        margin: 0,
        fontFamily: EMAIL_HEADING_STACK,
        fontSize: `${EMAIL_TEXT.h1}px`,
        lineHeight: `${EMAIL_TEXT.h1 + 6}px`,
        fontWeight: 700,
        letterSpacing: "-0.4px",
        color: EMAIL_COLOURS.ink,
        wordBreak: "break-word" as const,
      }}
    >
      {children}
    </h1>
  )
}
