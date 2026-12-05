import type { ReactNode } from "react"

import { EMAIL_COLOURS, EMAIL_BODY_INK, EMAIL_FONT_STACK, EMAIL_TEXT } from "@/lib/design/tokens"

// A paragraph of body text.
//
// Text from a person (a product title, a rejection reason) is passed as a child
// and React escapes it: a vendor's "<script>" is shown as those characters, never
// run. `word-break` is set because a title with no spaces in it is a real string
// somebody can type, and it must wrap rather than push the layout sideways.

export interface ParagraphProps {
  children: ReactNode
  /** `muted` for the second line of a block, `ink` for a sentence that matters. */
  tone?: "body" | "muted" | "ink"
}

export function Paragraph({ children, tone = "body" }: ParagraphProps) {
  return (
    <p
      className={tone === "muted" ? "em-muted" : tone === "ink" ? "em-ink" : "em-body"}
      style={{
        margin: `0 0 ${EMAIL_TEXT.body}px`,
        fontFamily: EMAIL_FONT_STACK,
        fontSize: `${EMAIL_TEXT.body}px`,
        lineHeight: "26px",
        color:
          tone === "muted" ? EMAIL_COLOURS.muted : tone === "ink" ? EMAIL_COLOURS.ink : EMAIL_BODY_INK,
        wordBreak: "break-word" as const,
      }}
    >
      {children}
    </p>
  )
}
