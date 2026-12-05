# Email review, second pass

Every message Affilova sends, rendered from the template that sends it, at the
widths and colour schemes a reader actually meets.

This folder is the evidence for the editorial rewrite: the previous set of
screenshots is in `../emails/`, and the difference is the point. **The PNGs are
committed; the pages they were taken from are not** (`html/` is gitignored,
because it is generated).

| File | What it is |
| --- | --- |
| `<template>-600-light.png` | The message at 600px, the widest a mail client gives it. |
| `<template>-600-dark.png` | The same message in dark mode, from the message's own `prefers-color-scheme` block. |
| `<template>-360-light.png` | The same message on a phone. |
| `purchase_receipt-360-dark.png`, `step_up_code-360-dark.png` | The two messages read on a phone in a hurry, in dark mode. |

The names are the ones in `emails/catalog.ts`, which is what the admin style guide
lists.

## How these were made

Not mock-ups and not a second implementation. The HTML is the template's own
output, taken from the `srcdoc` of the frames on the style guide's **Emails** page
(`/design/emails`), and rendered in headless Chrome.

```bash
# 1. Write one page per template per variant, from the guide's own frames.
SCREENS=1 pnpm vitest run scripts/design-review/render-emails.test.ts

# 2. Screenshot them, and refuse to save a broken one.
node scripts/design-review/capture-emails.mjs
#    CHROME_PATH=/path/to/chrome if Playwright has no browser of its own.
```

The harness checks each page **before** it takes the picture, and refuses to save
one that has a failing image, a console error, or a text/background pair under
4.5:1 (3:1 for large text). A screenshot of a broken email looks like a design
decision, so the run fails instead. Two real faults were found this way: dark-mode
footer links that kept their light-mode grey, and a floated button that made the
fallback link wrap up beside it.

One adjustment is made to the review page only, never to a template: the
wordmark's absolute URL points at a local copy of the same file, because a review
machine cannot resolve `affilova.example` and a broken image would hide a layout
problem behind a broken image. Everything else, including every style, is the
template's own.

The four `supabase_*` files show Supabase's template variables
(`{{ .SiteURL }}`, `{{ .TokenHash }}`) where an address or a link would be: those
messages are sent by Supabase, not by this application, and the files the owner
pastes into the dashboard are in `emails/dist/`.

## What to look for

- The band: wordmark left, category right, nothing centred.
- The headline in the serif face, one line of it per message, at the same left
  edge as the kicker, the cards and the button.
- The note: one sentence with a rule, in a different position per template type.
- The receipt: hairline rows, the total larger, the order number in monospace as
  the card's header.
- The button: one per message, 46px high, with its link printed underneath.
- Nothing cut off at 360px, and no line wider than the card.
- Dark mode: a warm near-black page, a surface one step up, the same greens, and
  no white-on-white anywhere.
