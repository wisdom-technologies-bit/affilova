import { EMAIL_COLOURS } from "@/lib/design/tokens"

// A divider, in one of three shapes.
//
// A hairline is the default: the rule between two blocks of a page. Dots are used
// once, in the receipt, between the product and the totals. An accent rule (a
// short green bar running into a hairline) closes a message that has a figure at
// its centre. Each template names its divider; none of them picks at random.

export type DividerKind = "hairline" | "dots" | "accent-rule"

export interface DividerProps {
  kind?: DividerKind
  /** Top and bottom space, in pixels. */
  space?: number
}

export function Divider({ kind = "hairline", space = 22 }: DividerProps) {
  if (kind === "dots") {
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
              align="center"
              data-skip-in-text="true"
              style={{ padding: `${space}px 0`, textAlign: "center" }}
            >
              <span
                className="em-muted"
                style={{
                  fontSize: "14px",
                  letterSpacing: "7px",
                  lineHeight: "10px",
                  color: EMAIL_COLOURS.muted,
                }}
              >
                • • •
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    )
  }

  if (kind === "accent-rule") {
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
            <td style={{ padding: `${space}px 0` }}>
              <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0}>
                <tbody>
                  <tr>
                    <td
                      width="56"
                      height="3"
                      style={{
                        width: 56,
                        height: 3,
                        backgroundColor: EMAIL_COLOURS.accentInk,
                        fontSize: 0,
                        lineHeight: "3px",
                      }}
                    />
                    <td
                      height="3"
                      className="em-rule"
                      style={{
                        height: 3,
                        backgroundColor: EMAIL_COLOURS.rule,
                        fontSize: 0,
                        lineHeight: "3px",
                      }}
                    />
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>
    )
  }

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
          <td style={{ padding: `${space}px 0` }}>
            <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0}>
              <tbody>
                <tr>
                  <td
                    height="1"
                    className="em-rule"
                    style={{ height: 1, backgroundColor: EMAIL_COLOURS.rule, fontSize: 0, lineHeight: "1px" }}
                  />
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  )
}
