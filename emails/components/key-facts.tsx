import {
  EMAIL_COLOURS,
  EMAIL_FONT_STACK,
  EMAIL_MONO_STACK,
  EMAIL_TEXT,
} from "@/lib/design/tokens"

// The facts of a staff message, as a compact table.
//
// Dense on purpose: a person opening a VAT reminder or a reconciliation alert is
// looking for three numbers and a date, not reading a page. One rule at the top,
// one between rows, no card and no fill, values right aligned so the figures line
// up down the column. Nothing here is decorative, because nothing here is read for
// pleasure.

export interface KeyFact {
  label: string
  value: string
  /** A code, not prose: an order number, a period. */
  mono?: boolean
}

export interface KeyFactsProps {
  rows: readonly KeyFact[]
}

export function KeyFacts({ rows }: KeyFactsProps) {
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
        {rows.map((row, index) => (
          <tr key={`${row.label}-${index}`}>
            <td
              className="em-rule"
              style={{
                width: "46%",
                padding: "10px 12px 10px 0",
                borderTop: `1px solid ${EMAIL_COLOURS.rule}`,
                borderBottom: index === rows.length - 1 ? `1px solid ${EMAIL_COLOURS.rule}` : "none",
                verticalAlign: "top",
              }}
            >
              <span
                className="em-muted"
                style={{
                  fontFamily: EMAIL_FONT_STACK,
                  fontSize: `${EMAIL_TEXT.small}px`,
                  lineHeight: "19px",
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
                padding: "10px 0",
                borderTop: `1px solid ${EMAIL_COLOURS.rule}`,
                borderBottom: index === rows.length - 1 ? `1px solid ${EMAIL_COLOURS.rule}` : "none",
                textAlign: "right" as const,
                verticalAlign: "top",
              }}
            >
              <span
                className="em-ink"
                style={{
                  fontFamily: row.mono === true ? EMAIL_MONO_STACK : EMAIL_FONT_STACK,
                  fontSize: row.mono === true ? `${EMAIL_TEXT.small}px` : "15px",
                  lineHeight: "20px",
                  fontWeight: 600,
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
  )
}
