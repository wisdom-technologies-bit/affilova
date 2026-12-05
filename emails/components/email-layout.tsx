import { Body, Head, Html, Link } from "@react-email/components"
import type { ReactNode } from "react"

import { EMAIL_CSS } from "@/emails/components/email-css"
import { EMAIL_LOGO_PATH, HeaderBand } from "@/emails/components/header-band"
import { Headline } from "@/emails/components/headline"
import { Kicker } from "@/emails/components/kicker"
import { Spacer } from "@/emails/components/spacer"
import type { BrandingUrls } from "@/emails/types"
import {
  EMAIL_COLOURS,
  EMAIL_FONT_STACK,
  EMAIL_MAX_WIDTH,
  EMAIL_MUTED_INK,
  EMAIL_TEXT,
} from "@/lib/design/tokens"
import { LEGAL, legalIdentityLine } from "@/lib/site-config"

// The frame every message is sent in.
//
// What is fixed here, so no template has to remember it:
//
//   * `lang="en"`, `dir="ltr"` and a charset, so a client does not guess;
//   * a preheader, hidden from the body, which is the line a client shows next to
//     the subject;
//   * the band: the white wordmark at the left, the category at the right;
//   * the kicker and the one h1, left aligned, in that order;
//   * the footer: why the message arrived, how to reach a person, the legal
//     identity line from lib/site-config.ts, and the four pages that exist.
//
// What is never here: a tracking pixel, an open counter, a web font, a
// stylesheet that is not ours, or a link that is not absolute https. The one
// `<style>` block is dark mode and the phone rules, written from the tokens.
//
// Two tones. `paper` is the editorial page: warm paper with white cards on it,
// used for anything about a purchase or a payout. `surface` is a dense white
// page, used for staff mail where the reader wants a table, not a page.

/** The category of a message, which decides the word in the band. */
export type EmailCategory = "Receipt" | "Sale" | "Commission" | "Payout" | "Security" | "Account" | "Finance" | "Test"

/** The small caps line beside the wordmark. A category, never a slogan. */
const TAGLINE: Readonly<Record<EmailCategory, string>> = {
  Receipt: "Purchase receipt",
  Sale: "Sale notice",
  Commission: "Commission notice",
  Payout: "Payout notice",
  Security: "Security notice",
  Account: "Account notice",
  Finance: "Finance notice",
  Test: "Test message",
}

export interface EmailLayoutProps {
  branding: BrandingUrls
  /** The category: the band's tagline, and the word the kicker repeats. */
  category: EmailCategory
  /** The small word above the headline: "Receipt", "Payout", "Finance". */
  kicker: string
  /** The one heading of the message. */
  heading: string
  /** The line a mail client shows next to the subject. */
  previewText: string
  /** Why this message arrived. The first sentence of the footer. */
  reason: string
  children: ReactNode
  /** `paper` puts the content on warm paper with white cards; `surface` is white. */
  tone?: "paper" | "surface"
}

export function EmailLayout({
  branding,
  category,
  kicker,
  heading,
  previewText,
  reason,
  children,
  tone = "paper",
}: EmailLayoutProps) {
  const siteUrl = trimTrailingSlashes(branding.siteUrl)
  const logoUrl = `${siteUrl}${EMAIL_LOGO_PATH}`
  const legalLine = legalIdentityLine(LEGAL)
  const supportEmail = LEGAL.supportEmail.trim()
  const content = tone === "paper" ? EMAIL_COLOURS.page : EMAIL_COLOURS.card
  // The class is what dark mode repaints. A cell with an inline background and no
  // class would stay paper-coloured under dark text, which is exactly the
  // white-on-white failure the contrast check exists to catch.
  const contentClass = tone === "paper" ? "em-page" : "em-card"

  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <meta name="x-apple-disable-message-reformatting" content="" />
        <style dangerouslySetInnerHTML={{ __html: EMAIL_CSS }} />
      </Head>
      <Body
        className="em-page"
        style={{
          margin: 0,
          padding: 0,
          backgroundColor: EMAIL_COLOURS.page,
          fontFamily: EMAIL_FONT_STACK,
        }}
      >
        {/* The preheader: what a client shows beside the subject, never in the body. */}
        <div
          style={{
            display: "none",
            overflow: "hidden",
            lineHeight: "1px",
            opacity: 0,
            maxHeight: 0,
            maxWidth: 0,
          }}
          data-skip-in-text="true"
        >
          {previewText}
        </div>

        <table
          role="presentation"
          width="100%"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          className="em-page"
          style={{ width: "100%", backgroundColor: EMAIL_COLOURS.page, borderCollapse: "collapse" }}
        >
          <tbody>
            <tr>
              <td align="center" style={{ padding: 0 }}>
                <table
                  role="presentation"
                  width={EMAIL_MAX_WIDTH}
                  cellPadding={0}
                  cellSpacing={0}
                  border={0}
                  className={tone === "paper" ? "em-container em-page" : "em-container em-card"}
                  style={{
                    width: `${EMAIL_MAX_WIDTH}px`,
                    maxWidth: `${EMAIL_MAX_WIDTH}px`,
                    backgroundColor: content,
                    borderCollapse: "collapse",
                  }}
                >
                  <tbody>
                    <tr>
                      <td>
                        <HeaderBand logoUrl={logoUrl} tagline={TAGLINE[category]} />
                      </td>
                    </tr>
                    <tr>
                      <td
                        className={`em-pad ${contentClass}`}
                        style={{ padding: "26px 28px 0", backgroundColor: content }}
                      >
                        <Kicker>{kicker}</Kicker>
                        <Spacer height={10} />
                        <Headline>{heading}</Headline>
                        <Spacer height={18} />
                        {children}
                      </td>
                    </tr>
                    <tr>
                      <td
                        className={`em-pad ${contentClass}`}
                        style={{ padding: "4px 28px 30px", backgroundColor: content }}
                      >
                        <Footer siteUrl={siteUrl} contactUrl={branding.contactUrl} supportEmail={supportEmail} legalLine={legalLine} reason={reason} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </Body>
    </Html>
  )
}

interface FooterProps {
  siteUrl: string
  contactUrl: string
  supportEmail: string
  legalLine: string
  reason: string
}

/**
 * The last block of every message.
 *
 * The rule, why the message arrived, a person to write to, the registered
 * identity, and a quiet row of the four pages that exist. There is no unsubscribe
 * link, because none of these is marketing: the sentence says so, so nobody goes
 * looking for one and marks the message as spam instead.
 */
function Footer({ siteUrl, contactUrl, supportEmail, legalLine, reason }: FooterProps) {
  const pages = [
    { label: "Home", href: `${siteUrl}/` },
    { label: "Contact", href: contactUrl },
    { label: "Terms", href: `${siteUrl}/terms-of-service` },
    { label: "Privacy", href: `${siteUrl}/privacy-policy` },
    { label: "Refund policy", href: `${siteUrl}/refund-policy` },
  ]

  return (
    <div>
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
              height="1"
              className="em-rule"
              style={{ height: 1, backgroundColor: EMAIL_COLOURS.rule, fontSize: 0, lineHeight: "1px" }}
            />
          </tr>
        </tbody>
      </table>
      <Spacer height={16} />
      <p
        className="em-muted"
        style={{
          margin: 0,
          fontFamily: EMAIL_FONT_STACK,
          fontSize: "12px",
          lineHeight: "19px",
          color: EMAIL_MUTED_INK,
        }}
      >
        {reason}
      </p>
      <Spacer height={8} />
      <p
        className="em-muted"
        style={{
          margin: 0,
          fontFamily: EMAIL_FONT_STACK,
          fontSize: "12px",
          lineHeight: "19px",
          color: EMAIL_MUTED_INK,
        }}
      >
        {supportEmail === "" ? "Questions? Use the " : `Questions? Write to ${supportEmail}, or use the `}
        <Link
          href={contactUrl}
          className="em-link"
          style={{ color: EMAIL_COLOURS.brand, textDecoration: "underline" }}
        >
          contact page
        </Link>
        .
      </p>
      <Spacer height={8} />
      <p
        className="em-muted"
        style={{
          margin: 0,
          fontFamily: EMAIL_FONT_STACK,
          fontSize: "12px",
          lineHeight: "19px",
          color: EMAIL_MUTED_INK,
        }}
      >
        This is an account email about your own orders, payouts or sign-in, so there is no unsubscribe
        link.
      </p>
      {legalLine === "" ? null : (
        <>
          <Spacer height={10} />
          <p
            className="em-muted"
            style={{
              margin: 0,
              fontFamily: EMAIL_FONT_STACK,
              fontSize: `${EMAIL_TEXT.micro}px`,
              lineHeight: "17px",
              color: EMAIL_MUTED_INK,
            }}
          >
            {legalLine}
          </p>
        </>
      )}
      <Spacer height={12} />
      <p
        className="em-muted"
        style={{
          margin: 0,
          fontFamily: EMAIL_FONT_STACK,
          fontSize: "12px",
          lineHeight: "19px",
          color: EMAIL_MUTED_INK,
        }}
      >
        {pages.map((page, index) => (
          <span key={page.label}>
            {index === 0 ? null : " · "}
            <Link
              href={page.href}
              className="em-muted"
              style={{ color: EMAIL_MUTED_INK, textDecoration: "underline" }}
            >
              {page.label}
            </Link>
          </span>
        ))}
      </p>
    </div>
  )
}

/** A site URL is configured with or without a trailing slash; both work. */
function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "")
}

/** The width an email is designed for, re-exported for the tests and the guide. */
export { EMAIL_MAX_WIDTH }

// The logo constants moved to the band, which is the component that draws them.
// They are re-exported here because lib/email/templates.ts has always exported
// EMAIL_LOGO_PATH from this module and a caller may import it from either place.
export { EMAIL_LOGO_ALT, EMAIL_LOGO_HEIGHT, EMAIL_LOGO_PATH, EMAIL_LOGO_WIDTH } from "@/emails/components/header-band"
