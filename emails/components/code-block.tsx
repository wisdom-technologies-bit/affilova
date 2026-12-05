import { EMAIL_COLOURS, EMAIL_FONT_STACK, EMAIL_MONO_STACK, EMAIL_TEXT, emailRadiusPx } from "@/lib/design/tokens"

// A code a person reads off one screen and types into another.
//
// Large, monospace, widely spaced and centred in a tinted box, because the
// failure mode is a misread digit: 0 against O, 1 against l. The value is a
// string, never a number, so leading zeros survive. It is never a link: a link
// would be clickable by whoever else can read the inbox.

export interface CodeBlockProps {
  /** Six digits, as the caller validated them. */
  code: string
  /** What the code is for, in one line above it. */
  label?: string
}

export function CodeBlock({ code, label }: CodeBlockProps) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ width: "100%", borderCollapse: "collapse" }}
    >
      <tbody>
        <tr>
          <td
            className="em-inset em-rule"
            style={{
              backgroundColor: EMAIL_COLOURS.inset,
              border: `1px solid ${EMAIL_COLOURS.rule}`,
              borderRadius: `${emailRadiusPx("md")}px`,
              padding: "22px 16px 20px",
              textAlign: "center" as const,
            }}
          >
            {label === undefined ? null : (
              <p
                className="em-muted"
                style={{
                  margin: "0 0 10px",
                  fontFamily: EMAIL_FONT_STACK,
                  fontSize: `${EMAIL_TEXT.small}px`,
                  lineHeight: "18px",
                  color: EMAIL_COLOURS.muted,
                }}
              >
                {label}
              </p>
            )}
            <p
              className="em-ink"
              style={{
                margin: 0,
                fontFamily: EMAIL_MONO_STACK,
                fontSize: "34px",
                lineHeight: "40px",
                fontWeight: 700,
                letterSpacing: "10px",
                color: EMAIL_COLOURS.ink,
                textIndent: "10px",
                wordBreak: "break-all" as const,
              }}
            >
              {code}
            </p>
          </td>
        </tr>
      </tbody>
    </table>
  )
}
