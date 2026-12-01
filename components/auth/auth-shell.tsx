import type { ReactNode } from "react"
import Link from "next/link"

import { Logo } from "@/components/brand/logo"
import { Bank, CreditCard, SealCheck } from "@/components/ds/icons"
import { AUTH_PHOTOS, type AuthPhoto } from "@/lib/identity/auth-preview"
import { PAYOUT_DAYS_TEXT } from "@/lib/site-config"

// The frame every auth page sits in.
//
// Below 1024px it is one column: the wordmark, the form, and the two legal
// links. There is no panel, because a phone has no room for a second voice and
// the form is the only thing a person came for.
//
// From 1024px up it is two columns and the form is the hero: a dark panel on the
// left carries the product's voice, and the right column carries the task,
// centred, at a comfortable measure. The form is first in the DOM so a keyboard
// and a screen reader reach it before the panel; the panel is moved left with
// order classes only, so there is no viewport hook to wait for and nothing moves
// on load.
//
// The panel is the feature gradient token, not a flat fill: it is the one place
// outside a dashboard where the dark green appears, and it is the same green the
// feature card uses.
//
// The panel says three things a person can check for themselves, each with an
// icon and a word: files are scanned, payments are handled by Paystack, payouts
// land in a bank account on the days PAYOUT_DAYS_TEXT names. The number comes
// from lib/site-config.ts, never from this file.
//
// The photographs are plain <img> elements, not next/image: next.config.mjs sets
// `images: { unoptimized: true }`, so next/image would render the same <img> and
// add about 14 KB of client JavaScript to every auth page without optimising
// anything. Width and height are still on every one of them, so the box is
// reserved before the file arrives and nothing shifts.
//
// The composition is one tall arch with a second frame overlapping its lower
// right corner, and it is anchored to the bottom of the panel: the block takes
// the space that is left under the facts and puts the photographs at its foot,
// so the panel reads as a page with a floor rather than a corner with two
// pictures in it.
//
// It is drawn on every width from 1024px up, whatever the height, and it fits
// the height instead of disappearing: the block is the flexible row between the
// facts and the footer (flex-1, min-h-0), the arch is as tall as that row and its
// width follows from the file's own 2:3, and the second frame is a percentage of
// the same row, so both shrink together as the viewport shortens. The row is a
// size container, which is what lets the overlap and the lift be measured
// against the row rather than the panel: at 1440x900 the frames are their full
// 420px and 230px, and at 1366x625 (a laptop with about 625px of viewport) they
// are smaller but still drawn, with the facts and the footer links untouched.
//
// The old rule hid the composition below 760px of viewport height, which is
// nearly every laptop: 1366x768 gives a browser about 625px of viewport, so
// almost nobody saw it and the screenshots that showed it were taken at 900px.
// It is hidden only below 480px of viewport height now, where there is no room
// for a photograph beside the form.
//
// The panel never scrolls at any height (lg:overflow-hidden), the spacing inside
// it is measured in vh so the copy keeps its room as the viewport shortens, and
// on a phone neither photograph is rendered and neither is requested: they are
// lazy, and a lazy image inside a display:none box is never fetched. Both are
// decorative, so both carry alt="".
//
// Every colour is a token: the feature gradient for the panel, background for the
// page, text-muted for a supporting line. The only transition is the 150ms colour
// change on a link, and it is removed under prefers-reduced-motion by
// app/globals.css.

export interface AuthPanel {
  /** Panel headline, sentence case, eight words at most. */
  heading: string
  /** One sentence under the headline. */
  body: string
}

export interface AuthShellProps {
  children: ReactNode
  /** Panel copy for the desktop layout. Below 1024px nothing renders. */
  panel?: AuthPanel
}

const LINK_FOCUS = "focus-ring rounded-sm transition-colors duration-150"

const LEGAL_LINK =
  "rounded-sm underline underline-offset-2 transition-colors duration-150 hover:text-foreground focus-ring"

const PANEL_LINK =
  "rounded-sm underline decoration-white/40 underline-offset-4 transition-colors duration-150 hover:decoration-white focus-ring focus-visible:ring-offset-brand-900"

// The composition is drawn at every height from 480px of viewport up, and only
// where the panel exists at all (1024px of width). Under 480px the panel has no
// room for a photograph, so it is the facts alone, and it never scrolls.
const COMPOSITION_VISIBLE = "[@media(min-height:480px)]:flex"

// The row the photographs sit in, between the facts and the footer links.
//
// It is the panel's only flexible row (flex-1 with min-h-0), so its height is
// whatever is left once the copy and the footer have theirs. It is also a size
// container, so the frames inside it can be measured against the row's own
// height (cqh) rather than the viewport: that is what keeps the overlap
// proportional when the row is short.
const PHOTO_ROW =
  "mt-[clamp(1rem,3vh,2rem)] hidden min-h-0 flex-1 items-end [container-type:size]"

// The main frame is an arch: fully rounded top, rounded foot, cropped by
// object-cover. It fills the row's height and takes its width from the file's
// own 2:3, so it never needs a minimum width to stay a photograph rather than a
// thumbnail; 420px is the ceiling it stops growing at on a tall screen.
const ARCH_FRAME =
  "relative h-full max-h-[420px] aspect-[2/3] shrink-0 overflow-hidden rounded-t-full rounded-b-2xl border border-white/15 shadow-overlay"

// The second frame is a rounded rectangle, lifted off the first by a 4px ring in
// the panel's own colour, which is what makes the overlap read as a cut-out
// rather than a stack of two pictures. Its height is a share of the row, its
// width follows the file's 4:5, and it overlaps the arch by 22% of the row's
// height, which is the 92px overlap the panel had at 420px tall.
const CUTOUT_FRAME =
  "relative -ml-[22cqh] mb-4 h-[62%] max-h-[230px] aspect-[4/5] shrink-0 overflow-hidden rounded-2xl ring-4 ring-brand-900 shadow-overlay"

function PhotoFrames({ photos }: { photos: readonly AuthPhoto[] }) {
  const [main, secondary] = photos

  if (main === undefined) {
    return null
  }

  return (
    <div className={`${PHOTO_ROW} ${COMPOSITION_VISIBLE}`}>
      <div className={ARCH_FRAME}>
        <img
          src={main.src}
          alt={main.alt}
          width={main.width}
          height={main.height}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      </div>

      {secondary === undefined ? null : (
        <div className={CUTOUT_FRAME}>
          <img
            src={secondary.src}
            alt={secondary.alt}
            width={secondary.width}
            height={secondary.height}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>
      )}
    </div>
  )
}

// The three facts. Each one is true of this product today, and each one names
// the thing rather than describing how good it is.
function Facts() {
  const facts = [
    { icon: SealCheck, text: "Files are security scanned" },
    { icon: CreditCard, text: "Payments are handled by Paystack" },
    { icon: Bank, text: `Payouts go to your bank account, ${PAYOUT_DAYS_TEXT}` },
  ]

  return (
    <ul className="mt-8 space-y-3">
      {facts.map((fact) => (
        <li key={fact.text} className="flex items-start gap-3">
          <fact.icon size="md" className="mt-0.5 shrink-0 text-white/70" />
          <span className="text-body text-white/85">{fact.text}</span>
        </li>
      ))}
    </ul>
  )
}

export function AuthShell({ children, panel }: AuthShellProps) {
  return (
    <div className="min-h-screen bg-surface-subtle lg:grid lg:grid-cols-12 lg:bg-background">
      {/* Mobile: the wordmark and the form. */}
      <div className="mx-auto flex w-full max-w-[420px] flex-col px-6 py-10 sm:py-14 lg:order-2 lg:col-span-7 lg:mx-auto lg:max-w-[440px] lg:justify-center lg:px-0 lg:py-16">
        <div className="flex justify-center lg:hidden">
          <Link
            href="/"
            aria-label="Affilova home"
            className={`inline-flex min-h-11 items-center ${LINK_FOCUS}`}
          >
            <Logo variant="horizontal" tone="auto" className="h-8 w-auto" />
          </Link>
        </div>

        <div className="mt-8 rounded-2xl border border-border bg-background p-6 shadow-card sm:p-8 lg:mt-0 lg:rounded-none lg:border-0 lg:p-0 lg:shadow-none">
          {children}
        </div>

        <div className="mt-6 flex items-center justify-center gap-5 text-small text-text-subtle lg:hidden">
          <Link href="/terms-of-service" className={`inline-flex min-h-11 items-center ${LEGAL_LINK}`}>
            Terms of Service
          </Link>
          <Link href="/privacy-policy" className={`inline-flex min-h-11 items-center ${LEGAL_LINK}`}>
            Privacy Policy
          </Link>
        </div>
      </div>

      {panel ? (
        <aside
          aria-label="About Affilova"
          className="hidden lg:sticky lg:top-0 lg:order-1 lg:col-span-5 lg:flex lg:h-screen lg:flex-col lg:overflow-hidden lg:bg-feature-gradient lg:p-[clamp(1.25rem,5vh,3.5rem)]"
        >
          <Link
            href="/"
            aria-label="Affilova home"
            className={`inline-flex min-h-11 items-center self-start ${LINK_FOCUS} focus-visible:ring-offset-brand-900`}
          >
            <Logo variant="horizontal" tone="white" className="h-8 w-auto" />
          </Link>

          <div className="flex min-h-0 flex-1 flex-col py-[clamp(0.75rem,2vh,1.5rem)]">
            <div className="flex flex-col justify-center">
              <p className="max-w-[22ch] text-h1 text-white xl:text-display-sm">{panel.heading}</p>
              <p className="mt-3 max-w-[38ch] text-body text-white/80">{panel.body}</p>

              <Facts />
            </div>

            <PhotoFrames photos={AUTH_PHOTOS} />
          </div>

          <div className="flex flex-col gap-3 text-small text-white/60">
            <div className="flex items-center gap-5">
              <Link href="/terms-of-service" className={`inline-flex min-h-11 items-center ${PANEL_LINK}`}>
                Terms of Service
              </Link>
              <Link href="/privacy-policy" className={`inline-flex min-h-11 items-center ${PANEL_LINK}`}>
                Privacy Policy
              </Link>
            </div>
            <p>© Affilova</p>
          </div>
        </aside>
      ) : null}
    </div>
  )
}
