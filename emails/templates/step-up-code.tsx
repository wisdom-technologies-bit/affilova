import { CodeBlock, EmailLayout, Note, Paragraph, SecondaryText, Spacer } from "@/emails/components"
import { preheaderLine } from "@/emails/subject"
import type { BrandingUrls } from "@/emails/types"

// Payouts: the step-up code.
//
// The code is the whole message, so it is the largest thing in it and the only
// thing with a tint behind it. Three sentences surround it: what it is for, that
// it works once and expires, and what to do if it was not requested. There is no
// button, because there is nothing to click: a code that arrived as a link would
// be a code anyone reading the inbox could use.
//
// Nothing else is allowed in this message. No product, no order, no amount.

export type StepUpPurpose = "bank_change" | "withdrawal"

export interface StepUpCodeProps {
  /** Six digits. Rendered as given: the caller has already validated it. */
  code: string
  purpose: StepUpPurpose
  expiresInMinutes: number
  branding: BrandingUrls
}

const ACTION: Readonly<Record<StepUpPurpose, string>> = {
  bank_change: "change your payout account",
  withdrawal: "request a withdrawal",
}

export const STEP_UP_CODE_SUBJECT = "Your Affilova confirmation code"

export function stepUpCodeSubject(): string {
  return STEP_UP_CODE_SUBJECT
}

export function StepUpCode(props: StepUpCodeProps) {
  return (
    <EmailLayout
      branding={props.branding}
      category="Security"
      kicker="Security"
      heading="Your confirmation code"
      previewText={preheaderLine(`Use it to ${ACTION[props.purpose]}. It expires in ${props.expiresInMinutes} minutes.`)}
      reason="You are receiving this because a confirmation code was requested for your Affilova account."
      tone="paper"
    >
      <Paragraph>Use this code to {ACTION[props.purpose]}:</Paragraph>

      <Spacer height={4} />
      <CodeBlock code={props.code} label="Your code" />
      <Spacer height={16} />

      <Note placement="underline">
        It expires in {props.expiresInMinutes} minutes and works once. We will never ask you to read
        it out to anyone.
      </Note>

      <Spacer height={18} />
      <Paragraph tone="ink">
        If you did not request this, change your password and contact us.
      </Paragraph>

      <SecondaryText>
        The code was sent because someone signed in to your account and asked to{" "}
        {ACTION[props.purpose]}. If that was not you, the password change comes first.
      </SecondaryText>
    </EmailLayout>
  )
}

export const stepUpCodeSample: StepUpCodeProps = {
  code: "004821",
  purpose: "withdrawal",
  expiresInMinutes: 10,
  branding: { siteUrl: "https://affilova.example", contactUrl: "https://affilova.example/contact" },
}
