import type { ReactElement } from "react"

import { EmailLayout, Note, Paragraph, PrimaryButton, SecondaryText, Spacer } from "@/emails/components"
import { preheaderLine } from "@/emails/subject"
import type { BrandingUrls } from "@/emails/types"

// The four Supabase Auth emails.
//
// These are not sent by this application: Supabase sends them, and the HTML has
// to be pasted into the dashboard. So they cannot be rendered with real values
// here. They are rendered with Supabase's own template variables, exactly as
// docs/auth-setup.md documents them, and scripts/export-auth-emails.ts writes the
// four files an owner pastes in:
//
//   {{ .SiteURL }}      the project's Site URL, from Authentication, URL Configuration
//   {{ .TokenHash }}    the one-time token /auth/confirm verifies
//   {{ .Email }}        the address the message is going to
//   {{ .NewEmail }}     the address being added (Change Email only)
//
// {{ .ConfirmationURL }} is deliberately not used. The app verifies token_hash
// itself, and Supabase's own confirmation URL would bypass /auth/confirm. That is
// the same decision docs/auth-setup.md records.
//
// The file has to be self-contained: every style inline, every image absolute and
// built from {{ .SiteURL }}, no stylesheet to fetch, because the dashboard holds
// the whole document and nothing else comes with it.
//
// The four messages are shorter than a receipt on purpose. A sign-in link is read
// in a hurry on a phone, so each one is: what this is, the button, and the one
// sentence for "I did not ask for this".

/** The values Supabase substitutes. Never real addresses or tokens. */
export interface AuthTemplateVariables {
  siteUrl: string
  tokenHash: string
  email: string
  newEmail?: string
}

/** What a template needs: the variables plus the addresses the footer links to. */
export interface AuthEmailProps extends AuthTemplateVariables {
  branding: BrandingUrls
}

/** One of the four links, in the one shape /auth/confirm accepts. */
export function authConfirmUrl(input: {
  siteUrl: string
  tokenHash: string
  type: AuthLinkType
  next?: string
}): string {
  const base = `${input.siteUrl}/auth/confirm?token_hash=${input.tokenHash}&type=${input.type}`

  return input.next === undefined ? base : `${base}&next=${input.next}`
}

export type AuthLinkType = "signup" | "magiclink" | "recovery" | "email_change"

/**
 * The sample values: the literal variables, so a rendered file is a template
 * Supabase can use rather than a page about a fictional person.
 */
export const authSampleBranding: BrandingUrls = {
  siteUrl: "{{ .SiteURL }}",
  contactUrl: "{{ .SiteURL }}/contact",
}

export const authTemplateVariablesSample: AuthTemplateVariables = {
  siteUrl: "{{ .SiteURL }}",
  tokenHash: "{{ .TokenHash }}",
  email: "{{ .Email }}",
  newEmail: "{{ .NewEmail }}",
}

export const CONFIRM_SIGNUP_SUBJECT = "Confirm your Affilova email address"

export function ConfirmSignup(props: AuthEmailProps) {
  const url = authConfirmUrl({ siteUrl: props.siteUrl, tokenHash: props.tokenHash, type: "signup" })

  return (
    <EmailLayout
      branding={props.branding}
      category="Account"
      kicker="Account"
      heading="Confirm your email address"
      previewText={preheaderLine("One click and your Affilova account is ready.")}
      reason="You are receiving this because this address was used to sign up to Affilova."
      tone="paper"
    >
      <Note>
        Confirm {props.email} and the account is ready. The link works once and expires on its own.
      </Note>

      <Spacer height={20} />
      <PrimaryButton href={url} label="Confirm my email" />

      <Spacer height={18} />
      <Paragraph tone="muted">
        If you did not sign up, you can ignore this email and the address will not be used.
      </Paragraph>
      <SecondaryText>Affilova never asks for your password by email.</SecondaryText>
    </EmailLayout>
  )
}

export const MAGIC_LINK_SUBJECT = "Your Affilova sign-in link"

export function MagicLink(props: AuthEmailProps) {
  const url = authConfirmUrl({ siteUrl: props.siteUrl, tokenHash: props.tokenHash, type: "magiclink" })

  return (
    <EmailLayout
      branding={props.branding}
      category="Account"
      kicker="Account"
      heading="Your sign-in link"
      previewText={preheaderLine("Sign in to Affilova. The link works once.")}
      reason="You are receiving this because a sign-in link was requested for this address."
      tone="paper"
    >
      <Note>
        The link signs you in once. If it has expired, ask for another from the sign-in page: nothing
        is lost.
      </Note>

      <Spacer height={20} />
      <PrimaryButton href={url} label="Sign in to Affilova" />

      <Spacer height={18} />
      <Paragraph tone="muted">If you did not request this, you can ignore this email.</Paragraph>
      <SecondaryText>Affilova never asks for your password by email.</SecondaryText>
    </EmailLayout>
  )
}

export const RESET_PASSWORD_SUBJECT = "Reset your Affilova password"

export function ResetPassword(props: AuthEmailProps) {
  const url = authConfirmUrl({
    siteUrl: props.siteUrl,
    tokenHash: props.tokenHash,
    type: "recovery",
    next: "/auth/reset-password",
  })

  return (
    <EmailLayout
      branding={props.branding}
      category="Security"
      kicker="Security"
      heading="Choose a new password"
      previewText={preheaderLine("A password reset was requested for your Affilova account.")}
      reason="You are receiving this because a password reset was requested for this address."
      tone="paper"
    >
      <Note placement="underline">
        The button opens Affilova and asks for a new password. Your current password keeps working
        until you set the new one.
      </Note>

      <Spacer height={20} />
      <PrimaryButton href={url} label="Choose a new password" />

      <Spacer height={18} />
      <Paragraph tone="muted">
        If you did not request this, you can ignore this email. Your password has not changed.
      </Paragraph>
      <SecondaryText>Affilova never asks for your password by email.</SecondaryText>
    </EmailLayout>
  )
}

export const CHANGE_EMAIL_SUBJECT = "Confirm your new Affilova email address"

export function ChangeEmail(props: AuthEmailProps) {
  const url = authConfirmUrl({
    siteUrl: props.siteUrl,
    tokenHash: props.tokenHash,
    type: "email_change",
  })

  return (
    <EmailLayout
      branding={props.branding}
      category="Security"
      kicker="Security"
      heading="Confirm your new email address"
      previewText={preheaderLine("One click and Affilova starts using the new address.")}
      reason="You are receiving this because the email address on your Affilova account is being changed."
      tone="paper"
    >
      <Note>
        The account moves to {props.newEmail} once you confirm. Until then, this address stays the
        one we use.
      </Note>

      <Spacer height={20} />
      <PrimaryButton href={url} label="Confirm new email address" />

      <Spacer height={18} />
      <Paragraph tone="muted">If you did not request this, you can ignore this email.</Paragraph>
      <SecondaryText>Affilova never asks for your password by email.</SecondaryText>
    </EmailLayout>
  )
}

export const confirmSignupSample: AuthEmailProps = {
  ...authTemplateVariablesSample,
  branding: authSampleBranding,
}

/** The four files the export script writes, in the order the docs list them. */
export const AUTH_EMAIL_FILES: readonly {
  /** The file name under emails/dist. */
  file: string
  /** The Supabase dashboard template this file replaces. */
  template: string
  subject: string
  component: (props: AuthEmailProps) => ReactElement
}[] = [
  { file: "supabase-confirm-signup.html", template: "Confirm signup", subject: CONFIRM_SIGNUP_SUBJECT, component: ConfirmSignup },
  { file: "supabase-magic-link.html", template: "Magic Link", subject: MAGIC_LINK_SUBJECT, component: MagicLink },
  { file: "supabase-reset-password.html", template: "Reset Password", subject: RESET_PASSWORD_SUBJECT, component: ResetPassword },
  { file: "supabase-change-email.html", template: "Change Email Address", subject: CHANGE_EMAIL_SUBJECT, component: ChangeEmail },
]
