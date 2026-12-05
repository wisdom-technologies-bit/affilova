import { EMAIL_DARK_COLOURS, EMAIL_DARK_TINTS, EMAIL_TEXT } from "@/lib/design/tokens"

// The one stylesheet an email carries, and the reason it is allowed.
//
// Inline styles are the rule, because a client that strips the head must still
// show a readable message. Two things cannot be inline: a dark-mode override,
// which is a media query by definition, and the phone rules. Both are written
// here from the token file, so no colour in this string is a hex nobody measured.
//
// Apple Mail and Outlook for Mac honour `prefers-color-scheme`. Gmail's apps
// invert the message themselves and ignore all of it, which is why nothing in a
// template depends on this block: it is an improvement where it works, never the
// only place a colour is set.
//
// The class names are the contract: `.em-page`, `.em-card`, `.em-inset`,
// `.em-ink`, `.em-body`, `.em-muted`, `.em-rule`, `.em-band`, `.em-kicker`,
// `.em-link` and one pair per tint. Every element that carries an inline colour
// also carries its class, because an inline colour beats an inherited one: a
// footer link without `.em-muted` stays light-mode grey on a dark card, which the
// contrast check in the screenshot harness catches. `unwrapDarkModeCss` in emails/dark-mode.ts reads the same
// block back out, so the style guide can show dark mode in a frame that cannot
// ask the operating system anything.

const tintRules = (Object.keys(EMAIL_DARK_TINTS) as (keyof typeof EMAIL_DARK_TINTS)[])
  .map(
    (tint) => `  .em-tint-${tint} { background-color: ${EMAIL_DARK_TINTS[tint].surface} !important; }
  .em-tint-${tint}-ink { color: ${EMAIL_DARK_TINTS[tint].ink} !important; }`,
  )
  .join("\n")

export const EMAIL_CSS = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
@media (prefers-color-scheme: dark) {
  .em-page { background-color: ${EMAIL_DARK_COLOURS.page} !important; }
  .em-card { background-color: ${EMAIL_DARK_COLOURS.card} !important; }
  .em-inset { background-color: ${EMAIL_DARK_COLOURS.inset} !important; }
  .em-ink { color: ${EMAIL_DARK_COLOURS.ink} !important; }
  .em-body { color: ${EMAIL_DARK_COLOURS.body} !important; }
  .em-muted { color: ${EMAIL_DARK_COLOURS.muted} !important; }
  .em-rule { background-color: ${EMAIL_DARK_COLOURS.rule} !important; border-color: ${EMAIL_DARK_COLOURS.rule} !important; }
  .em-band { background-color: ${EMAIL_DARK_COLOURS.band} !important; }
  .em-kicker { color: ${EMAIL_DARK_COLOURS.accentInk} !important; }
  .em-link { color: ${EMAIL_DARK_COLOURS.accentInk} !important; }
${tintRules}
}
@media (max-width: 480px) {
  .em-container { width: 100% !important; max-width: 100% !important; }
  .em-pad { padding-left: 18px !important; padding-right: 18px !important; }
  .em-stack { display: block !important; width: 100% !important; max-width: 100% !important; }
  .em-stack-gap { padding-top: 14px !important; padding-left: 0 !important; }
  .em-h1 { font-size: ${EMAIL_TEXT.h1 - 4}px !important; line-height: ${EMAIL_TEXT.h1 + 2}px !important; }
  .em-figure { font-size: 28px !important; line-height: 34px !important; }
  .em-hide-sm { display: none !important; }
}
`.trim()
