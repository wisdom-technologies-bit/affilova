import type { ReactNode } from "react"

import { EMAIL_COLOURS, EMAIL_BODY_INK, EMAIL_FONT_STACK, EMAIL_TEXT } from "@/lib/design/tokens"

// The editor's note: the one human sentence in the message.
//
// Every email has one thing the reader needs to know next ("Your file is ready.
// The link works until the order closes"), and it is set apart so it is read
// first rather than skimmed as another paragraph.
//
// Three placements, chosen per template and fixed in the template source, never
// random: a left rule for a message about something that already happened, a top
// rule for a message about something that is waiting, an underline for a closing
// remark. A reader who gets two Affilova emails sees the same device used the
// same way, which is the opposite of a random accent.

export type NotePlacement = "left" | "top" | "underline"

export interface NoteProps {
  children: ReactNode
  placement?: NotePlacement
}

const BASE = {
  margin: 0,
  fontFamily: EMAIL_FONT_STACK,
  fontSize: "15px",
  lineHeight: "24px",
  color: EMAIL_BODY_INK,
  wordBreak: "break-word" as const,
} as const

export function Note({ children, placement = "left" }: NoteProps) {
  const style =
    placement === "top"
      ? {
          ...BASE,
          borderTop: `3px solid ${EMAIL_COLOURS.accentInk}`,
          paddingTop: "12px",
        }
      : placement === "underline"
        ? {
            ...BASE,
            borderBottom: `1px solid ${EMAIL_COLOURS.rule}`,
            paddingBottom: "14px",
          }
        : {
            ...BASE,
            borderLeft: `3px solid ${EMAIL_COLOURS.accentInk}`,
            paddingLeft: "14px",
          }

  return (
    <p className="em-body" style={style}>
      {children}
    </p>
  )
}

/** The type size of a note, so a template can space it without a second number. */
export const NOTE_SIZE = EMAIL_TEXT.body
