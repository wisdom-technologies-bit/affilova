# Supabase auth setup

Everything a person with dashboard access has to change for the Supabase auth
flow to work. Nothing here is done by the code in this repository: the settings
live in the Supabase project, and the four email templates are pasted into the
dashboard.

Work through the sections in order. Each one names the values exactly as they
appear in the dashboard; Supabase moves sections around between releases, so
match the label text rather than the menu position.

- [1. Values this app expects](#1-values-this-app-expects)
- [2. Site URL and redirect URLs](#2-site-url-and-redirect-urls)
- [3. Email sign-in settings](#3-email-sign-in-settings)
- [4. Google provider](#4-google-provider)
- [5. Custom SMTP through Brevo](#5-custom-smtp-through-brevo)
- [6. CAPTCHA with Cloudflare Turnstile](#6-captcha-with-cloudflare-turnstile)
- [7. Email templates](#7-email-templates)
- [8. Check it works](#8-check-it-works)
- [9. Where the code lives](#9-where-the-code-lives)

## 1. Values this app expects

The auth code reads the project URL and anon key through `lib/env.ts`, so these
must be set in the deployment environment (they are already listed in
`.env.example`):

| Variable | What it is |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | The project URL, `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The anon (publishable) key |
| `SUPABASE_SERVICE_ROLE_KEY` | The service role key. Server only; used to read `public.user_roles` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | The Turnstile **site key**, for the browser widget |
| `TURNSTILE_SECRET_KEY` | The Turnstile **secret key**, if anything server-side ever verifies a token itself |

The five hosts are also read from the environment, because the links in the
emails have to point at a real host:

| Variable | Example |
| --- | --- |
| `NEXT_PUBLIC_HOST_PUBLIC` | `affilova.vercel.app` |
| `NEXT_PUBLIC_HOST_AFFILIATE` | `affiliates.affilova.vercel.app` |
| `NEXT_PUBLIC_HOST_MERCHANT` | `merchants.affilova.vercel.app` |
| `NEXT_PUBLIC_HOST_ACCOUNT` | `account.affilova.vercel.app` |
| `NEXT_PUBLIC_HOST_ADMIN` | `admin.affilova.vercel.app` |

Hosts only, with no `https://` and no trailing slash. `NEXT_PUBLIC_APP_ENV` must
be `development`, `preview` or `production`; it decides whether cookies are
marked `Secure`.

Never put the service role key in a `NEXT_PUBLIC_*` variable.

## 2. Site URL and redirect URLs

**Authentication → URL Configuration.**

**Site URL** — this is the base of every link in the auth emails, because the
templates below start with `{{ .SiteURL }}`:

```
https://affilova.vercel.app
```

**Redirect URLs** — add all six, one per line, exactly as written:

```
https://affilova.vercel.app/**
https://affiliates.affilova.vercel.app/**
https://merchants.affilova.vercel.app/**
https://account.affilova.vercel.app/**
https://admin.affilova.vercel.app/**
http://localhost:3000/**
```

The five `vercel.app` hosts are the deployment hosts. `localhost` is for local
work. The `/**` matters: without it Supabase rejects any path on that host and
silently falls back to the Site URL, which loses the `token_hash` and lands the
user on the home page instead of the confirm route.

When a custom domain is added later, add its host here as well and set the
matching `NEXT_PUBLIC_HOST_*` variable. The two lists have to agree.

## 3. Email sign-in settings

**Authentication → Providers → Email.**

| Setting | Value | Why |
| --- | --- | --- |
| Enable email provider | on | Sign-up and sign-in use email and password |
| Confirm email | **on** | An address is proved before the account can sign in. The sign-up action and the sign-in action both depend on this: sign-in returns "Confirm your email address first." until the link is used |
| Secure email change | on | Both the old and the new address have to confirm a change |

**Password requirements** (same email provider section, or Authentication →
Password settings, depending on the dashboard version):

| Setting | Value | Why |
| --- | --- | --- |
| Minimum password length | **10** | Matches `lib/identity/schemas.ts`. A mismatch shows the user a Supabase error after the form has already accepted the password |
| Required characters | none | Length only. Strength comes from the breached-password check and the length rule |
| Prevent use of leaked passwords | optional | Available on the Pro plan and above. The app already checks the Have I Been Pwned range API itself (`lib/identity/password.ts`), so this is a second layer, not a requirement |

The app's own breached-password check fails open: if HIBP is unreachable, sign-up
continues. Turning this Supabase setting on as well means a leaked password is
still refused during an outage.

## 4. Google provider

1. In Google Cloud Console, create an OAuth 2.0 Client ID of type **Web
   application**.
2. Add this **Authorized redirect URI**, with your project ref in place:
   `https://<project-ref>.supabase.co/auth/v1/callback`
3. In Supabase, **Authentication → Providers → Google**: enable it and paste the
   client ID and client secret.

The app does not use Google's callback directly. `signInWithGoogleAction()` asks
Supabase for an authorization URL, the browser goes to Google, Google returns to
Supabase, and Supabase sends the browser to `/auth/callback` on this app with a
one-time `code`, which `app/auth/callback/route.ts` exchanges for a session.

Nothing needs to be added to Google for `/auth/callback`: it is reached from
Supabase, not from Google.

## 5. Custom SMTP through Brevo

Supabase's built-in email sender is rate limited and meant for testing, so
confirmation and reset emails have to go out through Brevo.

1. In Brevo, open **SMTP & API → SMTP** and create an SMTP key.
2. Verify the sender domain or address first, otherwise Brevo refuses to send.
3. In Supabase, **Authentication → Emails → SMTP Settings**: enable custom SMTP
   and fill in:

| Field | Value |
| --- | --- |
| Host | `smtp-relay.brevo.com` |
| Port | `587` |
| Username | the Brevo account login (the address shown with the SMTP key) |
| Password | the Brevo **SMTP key**, not the account password |
| Sender email | the verified sender address, e.g. `no-reply@affilova.com` |
| Sender name | `Affilova` |

Port 587 with STARTTLS is what Brevo recommends; 465 works too if your network
blocks 587. Keep the same sender address in `EMAIL_FROM` so the app's own
transactional email matches what auth sends.

Then send a test email from the same dashboard page and confirm it arrives
before asking anyone to sign up.

## 6. CAPTCHA with Cloudflare Turnstile

1. In Cloudflare, **Turnstile → Add widget**. Add the hosts
   `affilova.vercel.app`, `affiliates.affilova.vercel.app`,
   `merchants.affilova.vercel.app`, `account.affilova.vercel.app`,
   `admin.affilova.vercel.app` and `localhost`.
2. Copy the **site key** into `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and the **secret
   key** into `TURNSTILE_SECRET_KEY`.
3. In Supabase, **Authentication → Attack Protection** (labelled *Bot and Abuse
   Protection* in some versions): enable **Enable CAPTCHA protection**, choose
   **Turnstile** as the provider, and paste the secret key.

The actions pass the widget's token to Supabase as `captchaToken`. A failed
captcha comes back as the error code `captcha_failed`, which the app shows as
"Verification failed. Please try again."

If CAPTCHA protection is enabled in Supabase, every action that can create or
use a session must send a token, so the forms need the widget before this is
switched on.

### 6a. Does the project actually check the token?

The app cannot see the dashboard toggle. It hands `options.captchaToken` to
Supabase and Supabase either redeems it or ignores it, and both projects answer
the app the same way, so a project with the toggle off looks exactly like one
with it on until a bot signs up.

The **Sign-in bot protection** card on the admin Security page asks the project
directly. It makes one password sign-in attempt against the project's own Auth
REST endpoint with a reserved address (`affilova-captcha-probe@example.invalid`,
which RFC 2606 sets aside and no mailbox can own), a password generated for that
attempt and thrown away, and the deliberately invalid token
`affilova-probe-invalid`. No real account, no real credential, no address or
token in any log or audit row.

The steps, in this order, are what the card is checking for:

1. Open the Supabase dashboard and select the project.
2. Open **Authentication**.
3. Open **Attack Protection**. Some versions call this section **Bot and Abuse
   Protection**, and the documentation places it under **Settings →
   Authentication → Bot and Abuse Protection**. Match the words, not the menu
   position.
4. Turn on **Enable CAPTCHA protection**.
5. Choose **Cloudflare Turnstile** from the provider dropdown.
6. Paste the Turnstile **secret key** (Cloudflare → Turnstile → your widget →
   Secret Key). The site key is the browser's; this box is the secret one.
7. Save.
8. Back on the Security page, press **Check now**. A run is recorded in the audit
   log (`ops.auth_captcha_probe`) with who ran it, when, and the verdict. One run
   a minute, admin only.

### 6b. Every host the widget is rendered on

The Turnstile widget is registered in the Cloudflare dashboard against a
hostname list, and a host that is not on it cannot solve a challenge: the widget
reports an error (for example 110200) and the form stays disabled. The list has
to cover **every host the sign-in, sign-up and forgot-password pages are served
from**:

- `affilova.vercel.app`
- `affiliates.affilova.vercel.app`
- `merchants.affilova.vercel.app`
- `account.affilova.vercel.app`
- `admin.affilova.vercel.app`
- `localhost` (local work)

`docs/turnstile.md` holds the widget's own registered list, which also includes
`127.0.0.1` and the custom domain for later. The two lists have to agree, and a
custom domain added later has to be added in both places, in Cloudflare and in
**Authentication → URL Configuration** above.

Branch preview URLs (`affilova-git-<branch>-<team>.vercel.app`) are not
registered hostnames. Test on one of the hosts above.

### 6c. What the probe's answer means

| Supabase answered | The card says | Why |
| --- | --- | --- |
| `captcha_failed` (HTTP 400) | **Enforced** | The project tried to redeem the token, could not, and refused before looking at the account. The documented code for "CAPTCHA challenge could not be verified with the CAPTCHA provider" |
| `invalid_credentials` (HTTP 400) | **Not enforced** | The project reached the account lookup, which only happens when the token was never checked. The reserved address does not exist, so the refusal is the ordinary wrong-password answer |
| 429, 5xx, 401/403, an unrecognised body, a timeout or no network | **Could not check** | The answer says nothing about the toggle. It is never read as a pass |

The two refusals share the status 400, so the probe reads the `error_code` and not
the status. It also sends the anon key as `apikey` only: Supabase skips the
CAPTCHA check when the request carries an admin credential, so an `Authorization`
header would make the probe lie.

One attempt, five second timeout, no retry, one run a minute per admin.

### 6d. E2E: Cloudflare's test keys, against a local Supabase with CAPTCHA off

The E2E suite runs against the local Supabase in `supabase/config.toml`, which
has no `[auth.captcha]` section, so CAPTCHA is **off** there and the local project
accepts a form submission with any token. The browser gets its token from
Cloudflare's published test sitekey `1x00000000000000000000AA` (always passes),
and nothing in the suite relies on a real verification, because the test secret
always answers `success: true` for `example.com` with no action. See
`docs/e2e.md`, "Turnstile: Cloudflare's test keys, and what they do not cover".

Consequence for this probe: **a local run reports Not enforced**, and that is
correct. The local project really does ignore the token. Only a deployed project
with the dashboard toggle on reports Enforced, so the card is not part of the
E2E assertions.

### 6e. Where this came from

Read on 5 December 2026:

- <https://supabase.com/docs/guides/auth/auth-captcha> ("Enable CAPTCHA
  Protection"): the two providers, the dashboard path **Settings →
  Authentication → Bot and Abuse Protection → Enable CAPTCHA protection**, the
  provider dropdown, the secret key box, and the note that `localhost` has to be
  on the Cloudflare allowlist for local work.
- <https://supabase.com/docs/guides/auth/debugging/error-codes> ("Auth error
  codes"): `captcha_failed` is "CAPTCHA challenge could not be verified with the
  CAPTCHA provider. Check your CAPTCHA integration."

**UNVERIFIED by the documentation**, and taken from the Supabase Auth
implementation instead (<https://github.com/supabase/auth>, `internal/api/middleware.go`
and `internal/api/token.go`):

- The response envelope, `{"code":400,"error_code":"captcha_failed","msg":"..."}`.
  The error codes page names the code, not the JSON around it.
- That the check runs before the account lookup, which is what makes the
  `invalid_credentials` answer proof that the token was ignored.
- That `grant_type=password` is checked while `pkce`, `refresh_token` and
  `id_token` are exempt.
- That a request carrying an admin credential skips the check.

**UNVERIFIED**: the exact dashboard label in the release you are using. The
documentation says **Bot and Abuse Protection**; the sidebar of the same
documentation says **Bot Detection (CAPTCHA)**; this note says **Attack
Protection** because earlier sections of this file already do. The toggle's own
label, **Enable CAPTCHA protection**, is the part to look for.

## 7. Email templates

**Authentication → Emails → Templates.** Replace the content of four templates.

> **These four templates are files.** They are built with the same React Email
> system and tokens as every other Affilova message, and rendered to static HTML
> by `pnpm emails:export`:
>
> | Supabase template | File | Subject line |
> | --- | --- | --- |
> | Confirm signup | `emails/dist/supabase-confirm-signup.html` | `Confirm your Affilova email address` |
> | Magic link | `emails/dist/supabase-magic-link.html` | `Your Affilova sign-in link` |
> | Reset password | `emails/dist/supabase-reset-password.html` | `Reset your Affilova password` |
> | Change email address | `emails/dist/supabase-change-email.html` | `Confirm your new Affilova email address` |
>
> Open one file, copy the whole of it, and paste it into the template's **Message
> body (HTML)** box. Type the subject from the table into the **Subject line**
> box: Supabase keeps it, not this code. The variables (`{{ .SiteURL }}`,
> `{{ .TokenHash }}`, `{{ .Email }}`, `{{ .NewEmail }}`) are already in the files
> exactly as Supabase expects them.
>
> If a template is edited, run `pnpm emails:export`, review the diff in
> `emails/dist/`, and paste the file in again. The files are committed, so there
> is nothing to run before using them.

The subject lines are unchanged by the editorial rewrite: they already said what
each message was, and the rewrite did not find a shorter way to say it. What
changed is the body, which now uses the same band, serif headline, note and footer
as a receipt, so a sign-in link and a payout notice look like they come from the
same product.

Every link has this shape, and **none of them use `{{ .ConfirmationURL }}`**:

```
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=<type>
```

`/auth/confirm` reads `token_hash` and `type`, calls
`supabase.auth.verifyOtp()`, and only accepts these type values:
`signup`, `invite`, `magiclink`, `recovery`, `email_change`, `email`.

The four files are table-based with inline styles, one `<style>` block for dark
mode and the phone rules, and no remote asset other than the wordmark, whose
absolute URL is built from `{{ .SiteURL }}`. Each file is under 94 KB. Supabase
stores only the HTML body, so there is no plain-text part for these four; the
plain text of every other message is generated by the same renderer.

### The four templates

| Template | Subject | Link type | Note |
| --- | --- | --- | --- |
| Confirm signup | `Confirm your Affilova email address` | `signup` | |
| Magic Link | `Your Affilova sign-in link` | `magiclink` | |
| Reset Password | `Reset your Affilova password` | `recovery`, with `&next=/auth/reset-password` | The confirmed session lands on the page that asks for a new password |
| Change Email Address | `Confirm your new Affilova email address` | `email_change` | `{{ .NewEmail }}` is the address being added, and this is the only template that supports that variable |

The wording of all four is in `docs/email-copy.md`, with the rest of the product's
email copy, so it can be reviewed in one place.

## 8. Check it works

1. Sign up with a new address. The response is always "Check your email to
   confirm your account", whether or not the address was already registered.
2. Open the email and follow the button. It goes to
   `/auth/confirm?token_hash=...&type=signup`, which verifies the token and
   redirects to `/`.
3. Check the database: a row in `public.profiles` with `first_name`,
   `last_name` and `display_name` filled from the sign-up form (the migration
   `20261112000300_profile_names_from_metadata.sql` does that), and a `customer`
   row in `public.user_roles`.
4. Try to sign in before confirming: it must say "Confirm your email address
   first."
5. Use "Forgot password" and follow the email: the link ends on
   `/auth/reset-password`.
6. Try Google sign-in: it comes back through `/auth/callback` with a session.
7. Try an expired or already used link: it goes to
   `/sign-in?error=link_invalid` (the old `/auth/login` address redirects to `/sign-in`).

## 9. Where the code lives

| File | Job |
| --- | --- |
| `lib/identity/app-urls.ts` | Absolute URLs for the email links and OAuth callbacks |
| `lib/identity/safe-next.ts` | Validates a `next` value before it becomes a redirect |
| `lib/identity/password.ts` | Have I Been Pwned range check, fails open |
| `lib/identity/schemas.ts` | Zod schemas for every auth form |
| `lib/identity/session.ts` | `getAuthUser()` and `getUserRoles()` for server code |
| `lib/supabase/middleware.ts` | `updateSession()`, the session refresh step. Not wired into `middleware.ts` yet |
| `app/auth/actions.ts` | Server actions: sign up, sign in, Google, sign out, reset, update password |
| `lib/security/auth-captcha-probe.ts` | The probe: one sign-in attempt with a reserved address and an invalid token, and what the answer means |
| `lib/security/auth-captcha-probe-actions.ts` | The two admin actions behind the card: the last run, and a run (admin only, one a minute, audited) |
| `components/ops/security-panel.tsx` | The "Sign-in bot protection" card on the admin Security page |
| `app/auth/callback/route.ts` | OAuth code exchange |
| `app/auth/confirm/route.ts` | `token_hash` verification for the email links |

**Removed:** the legacy login under `app/api/auth/*` and `lib/auth.ts` was deleted
in `chore/remove-legacy`. The old `/auth/*` page addresses redirect to the new
pages (see `next.config.mjs`).
