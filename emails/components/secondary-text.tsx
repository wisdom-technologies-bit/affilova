import type { ReactNode } from "react"

import { EMAIL_COLOURS, EMAIL_FONT_STACK, EMAIL_TEXT } from "@/lib/design/tokens"

// The third line: a footnote, a closing sentence, a note under a button.
//
// The muted ink is 5.4:1 on paper, so this is still a line a person reads rather
// than decoration. It is never the only place something that matters appears: a
// link here is repeated as a real link elsewhere in the message.

export interface SecondaryTextProps {
  children: ReactNode
}

export function SecondaryText({ children }: SecondaryTextProps) {
  return (
    <p
      className="em-muted"
      style={{
        margin: `0 0 12px`,
        fontFamily: EMAIL_FONT_STACK,
        fontSize: `${EMAIL_TEXT.small}px`,
        lineHeight: "20px",
        color: EMAIL_COLOURS.muted,
      }}
    >
      {children}
    </p>
  )
}
