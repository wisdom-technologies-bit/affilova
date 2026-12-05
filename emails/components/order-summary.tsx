import {
  EMAIL_COLOURS,
  EMAIL_FONT_STACK,
  EMAIL_HEADING_STACK,
  EMAIL_MONO_STACK,
  EMAIL_TEXT,
  emailRadiusPx,
} from "@/lib/design/tokens"

// The numbers of a transaction, as a designed receipt.
//
// Not a table with zebra stripes: a white card on the warm paper, a label on the
// left and a value on the right, one hairline between rows, no fill and no
// alternating row colour. The total is the one row set larger, in the heading
// face, so the figure a buyer checks against their bank is the figure the eye
// lands on. An order number is set in the monospace face, because a string of
// digits and letters that someone may read aloud or type is a code, not prose.
//
// Two columns rather than a sentence: the value keeps its own line in the plain
// text version instead of being buried mid-sentence.

export interface OrderSummaryRow {
  label: string
  value: string
  /** The one figure the message is about: set larger, in the heading face. */
  emphasis?: boolean
  /** A code, not prose: the order number, a reference. */
  mono?: boolean
}

export interface OrderSummaryProps {
  rows: readonly OrderSummaryRow[]
  /** A closing line inside the card: what a fee is, when money arrives. */
  footnote?: string
  /** A line above the rows: "Order AFV-2026-000142". */
  title?: string
  /**
   * Set the title in the monospace face, at its own case.
   *
   * A code belongs in the mono face, and an order number in a narrow right-hand
   * column wraps to five lines on a 360px phone. As the card's own header line it
   * has the full width and reads as the label of the block, which is what it is.
   */
  titleMono?: boolean
}

export function OrderSummary({ rows, footnote, title, titleMono = false }: OrderSummaryProps) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      className="em-card em-rule"
      style={{
        width: "100%",
        borderCollapse: "collapse",
        backgroundColor: EMAIL_COLOURS.card,
        border: `1px solid ${EMAIL_COLOURS.rule}`,
        borderRadius: `${emailRadiusPx("md")}px`,
      }}
    >
      <tbody>
        <tr>
          <td style={{ padding: "6px 20px 4px" }}>
            {title === undefined ? null : (
              <p
                className="em-muted"
                style={{
                  margin: "10px 0 2px",
                  fontFamily: titleMono ? EMAIL_MONO_STACK : EMAIL_FONT_STACK,
                  fontSize: titleMono ? `${EMAIL_TEXT.small}px` : `${EMAIL_TEXT.micro}px`,
                  lineHeight: "18px",
                  fontWeight: 700,
                  letterSpacing: titleMono ? "0.6px" : "1.4px",
                  textTransform: titleMono ? undefined : ("uppercase" as const),
                  color: titleMono ? EMAIL_COLOURS.ink : EMAIL_COLOURS.muted,
                  wordBreak: "break-word" as const,
                }}
              >
                {title}
              </p>
            )}
            <table
              role="presentation"
              width="100%"
              cellPadding={0}
              cellSpacing={0}
              border={0}
              style={{ width: "100%", borderCollapse: "collapse" }}
            >
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.label}-${index}`}>
                    <td
                      className="em-rule"
                      style={{
                        width: "52%",
                        padding: "12px 12px 12px 0",
                        verticalAlign: "top",
                        borderTop: index === 0 ? "none" : `1px solid ${EMAIL_COLOURS.rule}`,
                      }}
                    >
                      <span
                        className="em-muted"
                        style={{
                          fontFamily: EMAIL_FONT_STACK,
                          fontSize: `${EMAIL_TEXT.small}px`,
                          lineHeight: "20px",
                          color: EMAIL_COLOURS.muted,
                        }}
                      >
                        {row.label}
                      </span>
                    </td>
                    <td
                      className="em-rule"
                      align="right"
                      style={{
                        padding: row.emphasis === true ? "10px 0 12px" : "12px 0",
                        verticalAlign: "top",
                        textAlign: "right" as const,
                        borderTop: index === 0 ? "none" : `1px solid ${EMAIL_COLOURS.rule}`,
                      }}
                    >
                      <span
                        className="em-ink em-figure"
                        style={{
                          fontFamily:
                            row.emphasis === true
                              ? EMAIL_HEADING_STACK
                              : row.mono === true
                                ? EMAIL_MONO_STACK
                                : EMAIL_FONT_STACK,
                          fontSize:
                            row.emphasis === true
                              ? `${EMAIL_TEXT.h2}px`
                              : row.mono === true
                                ? `${EMAIL_TEXT.small}px`
                                : "15px",
                          lineHeight: row.emphasis === true ? "28px" : "20px",
                          fontWeight: row.emphasis === true ? 700 : 600,
                          letterSpacing: row.mono === true ? "0.6px" : undefined,
                          color: EMAIL_COLOURS.ink,
                          wordBreak: "break-word" as const,
                        }}
                      >
                        {row.value}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
        {footnote === undefined ? null : (
          <tr>
            <td className="em-rule" style={{ padding: "10px 20px 14px", borderTop: `1px solid ${EMAIL_COLOURS.rule}` }}>
              <p
                className="em-muted"
                style={{
                  margin: 0,
                  fontFamily: EMAIL_FONT_STACK,
                  fontSize: `${EMAIL_TEXT.small}px`,
                  lineHeight: "19px",
                  color: EMAIL_COLOURS.muted,
                }}
              >
                {footnote}
              </p>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}
