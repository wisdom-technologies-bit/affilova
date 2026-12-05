import { Link } from "@react-email/components"

import { EMAIL_COLOURS, EMAIL_FONT_STACK } from "@/lib/design/tokens"

// A quiet link at the end of a block: the second action of a message.
//
// Underlined, in accent ink, with an arrow, and never the only way to do the one
// thing the message is about: that is the solid button's job. It exists so a
// template can offer "open the dashboard" without a second button competing with
// the first.

export interface TextLinkProps {
  href: string
  children: string
}

export function TextLink({ href, children }: TextLinkProps) {
  return (
    <p style={{ margin: 0, fontFamily: EMAIL_FONT_STACK, fontSize: "15px", lineHeight: "22px" }}>
      <Link
        href={href}
        className="em-kicker"
        style={{
          color: EMAIL_COLOURS.accentInk,
          fontWeight: 700,
          textDecoration: "underline",
        }}
      >
        {children}
      </Link>{" "}
      <span className="em-kicker" style={{ color: EMAIL_COLOURS.accentInk, fontWeight: 700 }}>
        &rarr;
      </span>
    </p>
  )
}
