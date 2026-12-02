# The Affilova design system

Affilova is calm financial software for people who sell and promote digital
products in Nigeria. The interface should read as trustworthy, precise and
polished: a product built by people who count money for a living, and who also
know what good software looks like in 2026.

The bar is not the crowded look of affiliate and marketing sites. Saturated
rainbow gradients, stock photographs of cash, emoji, giant unverifiable claims and
grids of generic icons all say "we are selling you something". This product says
"here is your money, here is what happened to it", and says it in a page worth
looking at.

What we use: a strong typographic hierarchy, generous but disciplined spacing, the
real product UI, specific copy, and a small, named set of surfaces that carry
depth and warmth: four gradients, two shadows, five tints, sixteen-pixel cards.
Those are tokens, not habits. A component reaches for `bg-feature-gradient` or
`shadow-card`; it never writes a gradient or a shadow of its own.

- Tokens: `app/globals.css`, `tailwind.config.ts`, and `lib/design/tokens.ts` for
  the same palette as data.
- Measured contrast: `lib/design/contrast.ts`, asserted in
  `lib/design/contrast.test.ts`.
- The style guide: `/design` on the admin host, behind the staff permission guard
  and the two-factor wrapper, noindex.

---

## 1. Principles

**Depth with a purpose.** A card sits on the page rather than being drawn on it:
a 1px border, a 16px corner and one soft shadow. A card that is clickable lifts
2px on hover and steps its shadow up, and both of those are removed under
`prefers-reduced-motion`. Depth is a token (`shadow-card`, `shadow-overlay`), never
a number typed into a component. Decoration that carries nothing is still removed.

**Colour with a job, and never alone.** Size, weight and space decide what a person
reads first. Green is the accent: the primary action, the active state, the logo,
the one feature surface. A tint is the second signal after the word, never the
only one, and every tint pair is measured at 4.5:1.

**Real product, real numbers.** Show the table, the amount, the status. A number
on a screen is a number the product measured, with its range and its unit.

**Say exactly what happens.** A confirmation names the action and its
consequence. A status is a word and an icon. An empty state says what is missing
and what to do next.

**Quiet by default, loud only for danger.** One primary action per view.
Destructive actions are the only thing allowed to raise their voice.

---

## 2. The anti-pattern list

Each of these is a reason to send a change back.

1. **No gradient written outside the token files.** Four gradients exist, they
   are named in `app/globals.css` and `lib/design/tokens.ts`, and a component uses
   the class: `bg-feature-gradient`, `bg-wash-gradient`, `bg-chart-fill-gradient`,
   `bg-bar-gradient`.
   `components/ds/tokens-only.test.ts` fails the build on a `linear-gradient`,
   `radial-gradient` or `conic-gradient` written anywhere else. What is still
   never allowed, token or not: a gradient used as text fill, a rainbow or
   multi-hue gradient, an animated gradient, and a gradient on a control's hover
   state. A gradient is a surface, and it never moves.
2. **Photography is allowed, under a rule.** Real people at real work, in neutral
   settings, licensed from Unsplash. Never money: no fanned cash, no handshakes,
   no people pointing at laptops. A photograph is never presented as a customer
   or a user: no name, quote, role or rating is attached to one. The full rule is
   in section 3a, and the approved files with their credits are in
   `docs/credits-photography.md`.
3. **No emoji.** Not in copy, not in a button, not in a toast. The scan fails on
   emoji ranges; typographic symbols (·, —, …, →, ✓) are text and are allowed.
4. **No invented statistics or testimonials.** No "10,000 sellers", no "₦2bn
   paid out", no quotes from customers who do not exist.
5. **No three-card grid of icons** as a section. If three facts matter, write
   them as a list with real numbers.
6. **No all-caps headings.** Column headers and labels are sentence case too.
7. **No giant superlatives.** No "the best", "the fastest", "the only platform
   you will ever need".
8. **No shadow outside the two tokens.** A card gets `shadow-card` and keeps its
   1px border, so its edge survives greyscale and a projector. An overlay gets
   `shadow-overlay`. `shadow-card-hover` is the step up under a pointer. A
   `shadow-md`, a `drop-shadow-*` or a hand-written `box-shadow` is a build
   failure. An icon never carries a shadow.
9. **No decorative illustration or glow.** No blurred colour blobs behind a hero,
   no glow rings, no noise textures, no "aurora" backgrounds. Depth comes from the
   two shadow tokens, not from light effects.
10. **No colour-only meaning.** A status, an alert or a trend always carries a
    word and, where it helps, an icon.

---

## 3. Tokens

Colour is stored in `app/globals.css` as a space-separated HSL triplet, so
Tailwind can put an alpha on it (`hsl(var(--border) / 0.5)`). The hex each triplet
resolves to is recorded in `lib/design/tokens.ts`. A test parses the CSS, converts
each triplet back to a colour and compares it with the palette, so the two cannot
drift.

### Neutrals

| Token | Hex | Use |
| --- | --- | --- |
| `--background` | `#FFFFFF` | The page. Every panel sits on it. |
| `--surface-subtle` | `#F7F8F7` | A quiet band: a table header, a summary box. |
| `--surface-muted` | `#EFF1EF` | A pressed row, a secondary control, a skeleton. |
| `--border` | `#E3E6E3` | The 1px rule: card edges, table rows, dividers. |
| `--border-strong` | `#CDD2CD` | A rule that has to be seen: a header underline, a hover edge. |
| `--border-control` | `#848B84` | The edge of a control. 3.50:1 on white, 3.08:1 on a muted surface. |
| `--foreground` | `#0E0F0D` | Body and heading text. |
| `--text-muted` | `#4B524B` | The second line: a description, a column header. |
| `--text-subtle` | `#6B736B` | The third line, placeholders, timestamps. 4.90:1 on white. |

`--border` and `--border-strong` are for separation, not for the edge of a
control: at 1.26:1 and 1.53:1 they are not visible enough to be the only thing
that says "this is a field" (WCAG 1.4.11). A control uses `--border-control`.

### Brand

| Token | Hex | Use |
| --- | --- | --- |
| `--brand-50` | `#EAF9F0` | The selected row, the quiet success surface. |
| `--brand-100` | `#D6F2E2` | The avatar disc, the hover on a selected row. |
| `--brand-500` | `#14A953` | Graphics only: the focus ring, a chart series, a progress bar. 3.07:1 on white, so never text. |
| `--brand-600` | `#107F3E` | Text on white and the primary button. 5.09:1. |
| `--brand-700` | `#0D6B34` | The primary button on hover, a link on white. |
| `--brand-900` | `#083F26` | The one dark panel in the product: the auth brand panel. |

The action green is one step darker than the logo green because the logo green
does not reach 4.5:1 with white text. `--brand-500` is for shapes; `--brand-600`
is for words.

### Semantic pairs

Each pair is a text colour on its own pale surface, measured at 4.5:1 or better.
Each is always drawn with an icon and a word.

| Pair | Text | Surface | Ratio |
| --- | --- | --- | --- |
| Success | `#0F6B35` | `#E8F6EE` | 5.94:1 |
| Warning | `#7A4B00` | `#FFF4DB` | 6.78:1 |
| Danger | `#B42318` | `#FDECEA` | 5.75:1 |
| Info | `#1D4E89` | `#E8F0FA` | 7.30:1 |

Tailwind utilities: `text-success`, `bg-success-subtle`, `border-success`, and the
same for `warning`, `danger` and `info`.

### Tints

Five pairs for a status chip and for a row that is not the selected one. Each is
a foreground measured on its own pale surface at 4.5:1 or better, and each chip
is still drawn with a word and an icon, so the colour is the third signal.

| Pair | Text | Surface | Ratio |
| --- | --- | --- | --- |
| Green | `#0B5B2C` | `#E6F6EC` | 7.36:1 |
| Amber | `#6E4400` | `#FDF3DA` | 7.63:1 |
| Blue | `#17457C` | `#E7EFFA` | 8.32:1 |
| Violet | `#4A2C7A` | `#F0EBFA` | 9.30:1 |
| Rose | `#8A1B36` | `#FDECF0` | 8.42:1 |
| Neutral | `#3F463F` | `#F1F3F1` | 8.72:1 |

Tailwind utilities: `bg-tint-green-bg`, `text-tint-green-fg`, and the same for
`amber`, `blue`, `violet`, `rose` and `neutral`. `bg-tint-neutral-bg` is the quiet
row background: a row that is not selected and not hovered, and the panel at the
foot of the sidebar that holds the app switcher. `danger` keeps the semantic
danger pair rather than a sixth tint, because red is the one colour the product
reserves for something that failed.

The tints have a second use now: a KPI card's icon disc. The disc is a 36px
circle of the tint surface with the tint foreground inside it, one tint per card
across the row (green, blue, violet, amber, rose). It is the second signal after
the card's label, never the first, and the label is never replaced by the icon.

### The feature surface

One dark card, at most once per page, for the number the page is about.

| Token | Hex | Use |
| --- | --- | --- |
| `--feature-surface` | `#083F26` | The dark card. The same green as brand-900, written out at full precision so the pair is measured against the colour it renders. |
| `--feature-foreground` | `#FFFFFF` | The label and the number on it. 12.00:1. |
| `--feature-foreground-muted` | `#C7D9CD` | The one definition line under the number. 8.14:1. |

Tailwind utilities: `text-feature-foreground`, `text-feature-foreground-muted`,
and `bg-feature` for a flat fill. A feature surface is painted with
`bg-feature-gradient` (below), which starts at brand-900 and lifts to brand-800 at
the far corner: one hue, two steps, no third colour. The contrast pairs above are
measured against brand-900, which is the darkest end, so every word on the card
clears 4.5:1 wherever it sits.

There is one of these per page and never a second: a page with two dark cards has
no focal point. The one exception is the auth panel, which is a whole panel rather
than a card, and which is the only other place the dark green appears.

### Charts

Five series, each readable as a label on white, each with its own marker shape and
dash pattern:

| Series | Hex | Marker | Dash |
| --- | --- | --- | --- |
| 1 | `#0F6B35` | circle | solid |
| 2 | `#1D4E89` | square | `6 3` |
| 3 | `#7A4B00` | triangle | `2 3` |
| 4 | `#6B3FA0` | diamond | `10 4 2 4` |
| 5 | `#B42318` | cross | `1 4` |

Two series are never told apart by hue alone: a line carries its dash pattern and
its marker, and every chart has a legend in words plus a text alternative with the
numbers.

The fill under a line is `bg-chart-fill-gradient` (brand-600 at 28 percent fading
to zero at the baseline) and it is drawn from the token, including inside an SVG:
`components/affiliate/clicks-chart.tsx` builds its `<linearGradient>` stops from
`GRADIENT.chartFill.stops`, so the picture and the CSS cannot drift.

Every chart in a dashboard is a `ChartFrame` and carries all five of these:

1. a title, drawn as the panel's `h3`;
2. one sentence of subtitle saying what it shows;
3. an `aria-label` on the plot that states the total and the busiest day, so the
   shape is never the only place a number lives;
4. a **View as table** disclosure holding the same numbers in a real `<table>`
   with a caption and scoped headers, reachable by keyboard and by a screen
   reader without a hover;
5. the same height in the loading, loaded and empty states, so nothing shifts.

#### The interactive layer

A chart a person can interrogate is one component, not one per screen:
`components/charts/interactive-chart.tsx`. The affiliate clicks and orders charts
and the merchant sales chart all render it, so the y axis, the crosshair, the
tooltip and the keyboard behave the same on every dashboard.

What it adds to the five rules above:

- **A labelled y axis.** Four or five ticks, in the unit the series is measured
  in: plain counts, or naira. A money axis is computed in whole naira, so a chart
  whose tallest day is ₦46,000 labels ₦0 to ₦60,000 rather than the same numbers
  multiplied by a hundred. The ticks come from `axisTicks` in
  `components/affiliate/chart-geometry.ts`, which prefers a step that lands four
  or five labels (1, 2, 3, 4, 5, 10 × a power of ten for counts; 1, 2, 2.5, 5, 10
  for money). Gridlines sit on the ticks, 1px, `border`.
- **A crosshair that snaps to the day.** The pointer selects a day slot, not a
  pixel: one vertical line at the centre of the day, a filled marker on each
  series at that day's value, and a dark tooltip (`bg-foreground`,
  `text-background`) with the date and every series value in words and numbers.
  The tooltip's left edge is a `clamp()`, so it cannot leave the plot: at 390px
  it is 11rem wide inside a 244px plot and it stays inside.
- **One tab stop, and the arrow keys.** The plot is a single `role="img"` with
  `tabIndex={0}` and an `aria-label` that states the totals. Focus lands on the
  most recent day; `ArrowLeft` and `ArrowRight` move a day, `Home` and `End` jump
  to the ends, `Escape` clears. The day under the cursor is announced in a polite
  `aria-live` region outside the plot ("19 Nov 2026. Clicks 236. Unique clicks
  161."), and an `aria-describedby` sentence says which keys work. The disclosure
  table stays the complete record.
- **A tap selects a day.** `pointerdown` sets the cursor, so a touch screen gets
  the tooltip without a hover, and a touch pointer does not clear it on lift the
  way a mouse does on leave.
- **A monotone curve.** The line is a Fritsch–Carlson monotone cubic
  (`monotonePath` in `components/charts/derive.ts`), not a Catmull-Rom spline.
  The difference is honesty: a Catmull-Rom curve can overshoot between two days
  and draw a peak that never happened, and a monotone curve cannot. A flat run
  keeps a horizontal tangent, so a flat series is a flat line and not a ripple.
- **An end marker.** The last day carries a filled dot with a soft ring. The ring
  breathes only when motion is allowed; with reduced motion it is a still halo.
- **A dashed crosshair and a dark tooltip with an arrow.** The crosshair is
  dashed so it never reads as a gridline, the gridlines are dotted, and the
  tooltip carries a small rotated square as its arrow.
- **Motion, scoped to permission.** The line draws itself in 700ms, the fill and
  any dashed second series fade in over the same 700ms, and the bars rise in a
  30ms stagger. All of it is CSS, all of it is declared inside
  `@media (prefers-reduced-motion: no-preference)`, and the keyframes touch only
  opacity and transform. The chart height is a class (`h-52`, `h-40`, `h-56`),
  identical in the loading, loaded and empty states.

#### The rest of the kit

Every shape on a dashboard is one of seven, all in `components/charts/`, and each
one is a `ChartFrame` with the five rules above:

| Shape | Component | What it is for |
| --- | --- | --- |
| Sparkline | `sparkline.tsx` | 64×28, inside a metric card: the days behind the value, with an end dot. `aria-hidden`, because the value is already text and the card states the highest day in a visually hidden sentence. Hidden below three points; the slot keeps its height. |
| Area / line | `interactive-chart.tsx` | The primary series as a 2.5px monotone line over the `chart-fill` gradient; a second series dashed; a labelled axis. |
| Bars | `interactive-chart.tsx` | Rounded tops, `bg-bar-gradient`, the peak bar in `brand-800` under a diagonal SVG hatch with its value in words above it ("9 orders"). Emphasis only: every bar keeps its true height. |
| Donut | `donut.tsx` | A 12px ring, round caps, a 3px gap, and a compact figure in the middle (`₦158.7k`). Hover or focus a legend row and its amount takes the middle. The legend always carries every amount as text. |
| Funnel | `funnel.tsx` | Three or four bars on one scale (the first step's count), with the step rate in words between them. The first bar is `brand-600`. |
| Stacked share bar | `stacked-share-bar.tsx` | One bar split into labelled segments, with a legend of words, amounts and shares underneath. The shares sum to exactly 100 (floor, then largest remainders). |
| Weekday strip | `day-of-week-strip.tsx` | Seven cells, Monday to Sunday, each with its total printed and a tint that follows the value. Shown only when the range holds at least 7 days. |

Two derived figures need their rule stated where a reader can find it:

- **The compact figure in a ring** is `compactNaira`: whole naira below ₦1,000,
  thousands to one decimal below ₦1,000,000, millions below ₦1,000,000,000,
  billions above that, with a trailing `.0` dropped. It never grows past eight
  characters, which is what keeps it inside an 88px hole. The exact amount is
  always in the legend.
- **A weekday total** is a sum of the days in the range that fell on that
  weekday, read in `Africa/Lagos`. The seven totals add up to the series total.

### Type

Inter, self-hosted through `next/font`. Sizes in px, line heights in px.

| Class | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `text-display` | 48 / 52 | 600 | Public pages only: the line above the fold. |
| `text-display-sm` | 36 / 40 | 600 | A section opener on a public page, and the page title in `PageHeader`. |
| `text-h1` | 30 / 36 | 600 | One per page. The page title. |
| `text-h2` | 22 / 28 | 600 | A section title. |
| `text-h3` | 18 / 24 | 500 | A panel title inside a section. |
| `text-body` | 15 / 24 | 400 | Everything a person reads. |
| `text-dense` | 14 / 20 | 400 | Dashboards: table cells, KPI hints. |
| `text-small` | 13 / 18 | 400 | A helper line, a badge, a secondary action. |
| `text-caption` | 12 / 16 | 400 | The smallest allowed: a timestamp, a unit. |

Numbers and money are set in tabular lining figures with `.tabular`
(`font-variant-numeric: tabular-nums lining-nums`). That covers every table cell,
every KPI value and every `Money`.

### Space, shape, motion

- Spacing is a 4px base: `xs 4`, `sm 8`, `md 12`, `lg 16`, `xl 24`, `2xl 32`,
  `3xl 48`, `4xl 64`. Control heights are `control-sm 36`, `control-md 44`,
  `control-lg 52`.
- Radii: `sm 6`, `md 8`, `lg 12`, `xl 16`, `control 10`. A card is `rounded-2xl`
  (16px). A button and an input are `rounded-control` (10px). A chip is a pill
  (`rounded-full`). A pill is a chip or a segmented control, not a card; a circle
  is an avatar, an icon disc or a donut.
- Two shadows and one step: `shadow-card` (a very low-opacity ink under a large
  blur; the card keeps its 1px border), `shadow-card-hover` (the step up when a
  clickable card lifts 2px under a pointer, removed under reduced motion) and
  `shadow-overlay` (dialogs, sheets, popovers, menus, tooltips).
- Four gradients, named: `bg-feature-gradient` (brand-900 to brand-800 at 135
  degrees), `bg-wash-gradient` (brand-50 to background at 180 degrees),
  `bg-chart-fill-gradient` (brand-600 at 28 percent to zero at 180 degrees) and
  `bg-bar-gradient` (brand-500 to brand-600 at 180 degrees, for the vertical fill
  of a bar). A component never writes a gradient.
- Motion: 150ms, `cubic-bezier(0, 0, 0.2, 1)`, colour and transform only. Under
  `prefers-reduced-motion: reduce` transitions and animations are removed, not
  shortened. Three entrance timings are named in `app/globals.css` and all three
  are declared inside a `no-preference` block: a line draws in 700ms, a bar rises
  in 420ms with a 30ms stagger, and a card arrives in 300ms with a 40ms stagger
  (`.chart-draw`, `.chart-fade-in`, `.bar-grow`, `.card-rise`). The one animation
  in script, the feature card's count-up, asks the media query before it
  schedules a frame (`hooks/use-reduced-motion.ts`).
- Containers: dashboards 1280px, public pages 1200px, reading 70ch. A dashboard
  is centred above 1440px and fills the column below it.
- The shared shell: a 264px sidebar and a 64px topbar from 1024px up
  (`w-sidebar`, `h-topbar`).

### Gradients and shadows

The full set, with the reason each one exists. All five are declared once in
`app/globals.css`, recorded as data in `lib/design/tokens.ts`, and used through a
Tailwind class.

| Token | Class | What it is | Where it is used |
| --- | --- | --- | --- |
| `--gradient-feature` | `bg-feature-gradient` | brand-900 to brand-800, 135deg | The feature KPI card, the active sidebar pill, the auth panel. |
| `--gradient-wash` | `bg-wash-gradient` | brand-50 to background, 180deg | The soft tint behind a quiet panel: the overview empty state. |
| `--gradient-chart-fill` | `bg-chart-fill-gradient` | brand-600 at 28 percent to 0, 180deg | The fill under the clicks line. |
| `--gradient-bar` | `bg-bar-gradient` | brand-500 to brand-600, 180deg | The vertical fill of a bar. Both stops clear 3:1 on white, so the light end of a bar still has an edge (WCAG 1.4.11). |
| `--shadow-card` | `shadow-card` | ink at 6 percent, 24px blur | Every card on a dashboard. |
| `--shadow-card-hover` | `shadow-card-hover` | the same, one step up | A clickable card under a pointer, lifted 2px. |
| `--shadow-overlay` | `shadow-overlay` | ink at 18 percent, 32px blur | A dialog, sheet, popover, menu, tooltip or popover panel. |

Rules that come with them:

- A gradient is a surface. It is never a text fill, never on a control's hover,
  never animated, and never more than one hue.
- A card with a shadow keeps its 1px border.
- The hover lift is `transition-transform` plus the shadow step, and
  `prefers-reduced-motion` removes both.
- A gradient never sits behind body copy. The one exception is the auth panel,
  whose text is measured against the darkest stop.

### The shadcn mapping

`--primary`, `--primary-foreground`, `--secondary`, `--muted`, `--accent`,
`--destructive`, `--border`, `--input`, `--ring`, `--card`, `--popover` and
`--radius` are aliases of the tokens above (`--primary: var(--brand-600)` and so
on). Every `components/ui/*` primitive therefore inherits the system without being
edited, and a change to a token reaches all of them.

### Dark theme

A `.dark` block is defined in `app/globals.css` and is **not enabled**: nothing
sets the class, there is no theme provider, and no script reads the system
preference. The contrast pairs are asserted for the light theme only. A dark theme
has to earn its own pass before it is switched on.

---

## 3a. Photography

A photograph is allowed where it does real work: it shows a person at a desk, and
it makes the frame feel like a place rather than a form. It is never evidence. No
photograph is captioned as a customer, a seller, a partner or a user, and no name,
quote, role or rating is ever attached to one.

**What may be photographed**

- Real people at real work, in neutral settings: a desk, a wall, a window, a
  laptop, a phone.
- Licensed from Unsplash, with the photographer and the photo address recorded in
  `docs/credits-photography.md` before the file is committed.

**What may never be photographed**

- Money in any form: fanned cash, a wallet, a hand holding notes, a payout
  screenshot.
- A handshake, a high five, a thumbs up.
- A person pointing at a laptop screen, or a group gathered around one.
- Anything that reads as a testimonial, a rating or a before-and-after.

**How it is used**

- Decorative photographs carry `alt=""`. A photograph never carries information a
  person needs, so it is never the only place a fact lives.
- **At most three photographs on a page.** Two in the auth panel (an arch and an
  overlapping cut-out), one inside the app, where it is doing work: the overview's
  empty state.
- Each file is at most 200 KB. `components/ds/imagery.test.ts` checks every file
  in `public/images/photography/`, and checks that every image in rendered output
  carries an `alt` attribute.
- Shown with `object-cover` in any rounded frame: `rounded-2xl`, a pill, an arch
  (`rounded-t-full rounded-b-2xl`), or a ring. A soft shadow
  (`shadow-overlay`) and a 1px or 4px ring in the panel colour are allowed, and
  are what makes an overlap read as a composition rather than two rectangles.
- **No text over a photograph, with one exception:** a small flat chip (one
  colour, one alpha, no gradient, 12px text) may sit on it if it names the thing
  in the picture. No headline, no quote, no caption block, no gradient scrim.
- Loaded lazily, and never requested on a phone. A photograph is the first thing
  to go when a connection is slow.

The approved files, their photographers and their addresses are in
`docs/credits-photography.md`.

---

## 4. Component rules

### Primitives (`components/ui`)

- `Button`: `default` (brand-600, white label), `secondary`, `outline`, `ghost`,
  `destructive`, `link`. Sizes 36 / 44 / 52. `loading` disables the button, sets
  `aria-busy` and draws a spinner beside the label that was already there.
- `Input`, `Textarea`, `Select`: 44px, `--border-control`, the system focus ring,
  a disabled surface, and `aria-invalid` drawing a danger border. The border is
  never the only error signal: a `Field` renders the message and ties it to the
  control. `Input` takes `size="lg"` for the 48px auth field on a 10px radius;
  the size is a prop because height and radius are one property group, and a
  class passed in from outside loses to the primitive's own `h-control-md`
  depending on the order Tailwind emitted them in.
- `Checkbox`, `RadioGroup`, `Switch`: an 18px control (a switch is a track and a
  thumb), a 3:1 edge, and a state that changes shape as well as colour.
- `Tabs`: a muted track, a white active tab, and `shadow-card` on the active tab,
  which is the same depth language as a card.
- `Dialog`, `Sheet`, `Popover`, `DropdownMenu`, `Tooltip`, `AlertDialog`: the only
  surfaces with a shadow. Overlay is the ink at 40%.
- `Badge`: a quiet label in a rounded rectangle. A status is a `StatusBadge`, not
  a `Badge`.
- `Table`: a 40px header on `surface-subtle`, 1px row rules, sentence-case
  headers.
- `Card`: a 1px border, `rounded-2xl`, `shadow-card`. A clickable card adds
  `shadow-card-hover` and a 2px lift on hover, under `motion-safe` only.
- `Alert`: `default` and `destructive` in the semantic tokens.
- `Skeleton`: `surface-muted`, `animate-pulse`, hidden from screen readers.
- `Sonner`: the toast surface is the card surface with the overlay shadow.

### Composed components (`components/ds`)

- `PageHeader` — the page's only `h1`, an optional description, breadcrumbs and
  the page actions. Breadcrumbs are a `nav` with a list; the current page is text
  with `aria-current`, not a link.
- `Section` — an `h2`, a description, section actions and a 1px panel.
- `Stat` / `StatGrid` — a label, a tabular value, a hint, a trend in words and an
  optional flag. A description on the term carries the definition.
- `DataTable` — a real table with a caption and `scope` on every header, a row
  header in the first cell, right-aligned tabular numbers, a sticky header, and
  the same rows as cards below `md`. Loading, empty and error are states of the
  same table. Sorting and "Load more" are links, so the state lives in the URL and
  the table works before JavaScript loads.
- `EmptyState` — an icon slot, a title, a description and at most two actions.
- `StatusBadge` — a typed `StatusMap` from status to tone, label and icon. A
  status not in the map renders "Unknown" rather than nothing.
- `Field` — a label, help, an error and the required marker, wired to the control
  by id (`aria-describedby`, `aria-invalid`, `aria-required`). The control is
  passed as a function of the prepared attributes.
- `Money` — kobo in, naira out, tabular, an optional sign, a minus that is always
  written.
- `DateText` — Africa/Lagos, one format for the whole product, "Not set" instead
  of a zero date.
- `CopyField` — a read-only field plus a button that reports what happened in a
  live region.
- `ConfirmDialog` — the action in the title, the consequence in words, and a typed
  confirmation for anything irreversible.
- `InlineAlert` — info and success are polite (`role="status"`); warning and
  danger interrupt (`role="alert"`).
- `Toolbar` — search, filters and the list action, wrapping on a phone.
- `ChartFrame` — a title, a legend with a shape per series, and a required text
  alternative with the numbers.
- `EmptyPanel` — the designed empty state for a screen whose subject has not
  happened yet: one photograph from `public/images/photography` (`alt=""`, it is
  decoration), a heading, one sentence, the two or three real next steps that
  exist today as a numbered list, and one primary action. It sits on
  `bg-wash-gradient`, so an empty screen still looks like the product rather than
  like a failure. `components/merchant/overview-panel.tsx` and
  `components/catalog/product-list.tsx` both use it, with a different photograph
  each.

### Patterns this pass added

- **The metric card's sparkline and its sentence.** A card's shape is
  `aria-hidden` and its one fact is text: `Highest on 19 Nov 2026`, in a visually
  hidden `dd`. A screen reader hears a sentence, not a path, and the number the
  card is about stays the first thing it hears.
- **The count-up, and why the server renders the final figure.** The feature
  card's number is in the markup at its real value and the box is sized by an
  invisible copy of that value, so a page with no script is correct and the
  counting digits can never move the layout. The count runs once, for 600ms, when
  the page hydrates, and it does not start at all under reduced motion.
- **The compact figure in a ring, and the legend that backs it.** A full naira
  amount is wider than the hole of an 88px ring, so the middle prints a compact
  figure and the legend prints every exact amount. This is the fix for the
  overflow the last review found.
- **The phone's daily table.** The table is visible from `lg` up and sits behind
  the same disclosure the charts use below it, so a phone page ends where the
  reading ends. Both copies are the same component with the same columns; only one
  is ever displayed, so neither is a second version of the truth.

- **The date range popover** (`components/affiliate/date-range-picker.tsx`). The
  presets stay links, so the common case is one click and works before
  JavaScript. "Custom range" is a button that opens a real popover:
  `aria-expanded` and `aria-controls` on the button, `role="dialog"` on the panel,
  focus moved to the first date field on open and returned to the button on
  Escape, and a close on Escape, on a pointer press outside, and on the button
  itself. The panel is in the DOM and `hidden` when closed, so the form is part of
  the page for a reader and for a screenshot rather than appearing only after
  script runs. When a custom range is applied the button says the range in words
  ("14 Nov to 20 Nov") instead of "Custom range". The form is still a GET to the
  same path with the same `preset`, `from` and `to`, so the URL stays the state.

- **The product card** (`components/catalog/product-card.tsx`). A 16:10 cover
  (`object-cover`, `rounded-xl`) inside a 16px card, a status chip with an icon
  and a word on a tint, the title, the price in naira and tabular, and the actions
  in the footer. The card lifts 2px under a pointer (`hover:-translate-y-0.5`,
  removed by `motion-reduce`) and its title link is stretched over the whole card
  with `after:absolute after:inset-0`, so the card is one target while the footer
  actions stay separately reachable. The grid is three columns at 1280, two at
  768 and one at 390, where the card turns horizontal with the cover on the left.
  A product with no cover draws a tinted block with a Phosphor mark, never a
  broken image.

### Patterns the marketplace and my-links pass added

- **The photo product card** (`components/affiliate/marketplace-card.tsx`). A
  16:10 cover with `rounded-t-2xl` on its top corners, a flat category chip on the
  photo's lower left rather than a gradient over it, and a body in a fixed order:
  the title (two lines, the whole title in `title`), the vendor as an initials disc
  and a name, two lines of description, the commission strip, the price, the access
  chip, and one full-width action at the bottom. (Pass 5 replaced the tinted
  commission strip and the grey no-cover block; see the patterns below.) The card
  lifts 2px on `hover:-translate-y-0.5` with
  `shadow-card` stepping up to `shadow-card-hover`, and both are removed under
  `motion-reduce`. Unlike the catalog card, the title is the only link: the
  marketplace card carries a button, and a stretched link would sit under it.
  A product with no cover draws its category's tint and mark (pass 5).
- **A figure that is derived, and says so.** The earning on a card is
  `price in kobo × commission basis points ÷ 10000`, rounded **down** to the whole
  kobo, in `lib/affiliate/earnings.ts` and tested against a table of cases. It is
  always written as a sentence ("You earn ₦1,700 on each sale at full price"), it
  is never printed next to a coupon or a compare-at price, and a product whose
  earning rounds to nothing shows the commission alone rather than "₦0".
- **The sticky filter toolbar** (`components/affiliate/marketplace-browser.tsx`).
  One band under the page header, `sticky top-topbar` so it parks below the 64px
  topbar, pulled out of the page's gutter with `-mx-6 px-6` and given a bottom
  border and the page colour so nothing scrolls visibly beside it. Search, the
  category chips, the two selects and Clear filters all sit in it, and the result
  count is a polite live region inside it, so the count stays visible while the
  list scrolls. The chips scroll horizontally on a phone and the selected one is
  filled with the dark brand and carries a `Check` mark, so the selection is never
  colour alone. Clear filters is drawn only while a filter is set.
- **The link row card** (`components/affiliate/links-view.tsx`). One link is a
  row card, not a table row: a 56px tinted mark or cover, the product title, the
  link's own labels and status as small chips, the short link in a monospace pill
  with its copy button, four labelled figures in tabular numerals, and an icon
  action group with an accessible name on every button. Above three actions the
  extras move into a `DotsThree` menu. At 390 the row stacks into title, pill and a
  two-by-two grid of figures.
- **The copy confirmation.** `CopyButton` copies, then says "Copied" in a polite
  live region for two seconds and goes quiet. In the link pill the button is
  icon-only, so the confirmation is drawn next to it rather than inside it, and the
  button carries `Copy link for <product>` as its accessible name. The region is
  always in the DOM, visually hidden while idle, so the change is announced rather
  than inserted.

Where a screen already had its own version (`components/affiliate/*`,
`components/payouts/ui.tsx`, `components/app-shell/page-header.tsx`), it is now a
thin wrapper over the `components/ds` component with the same export name and the
same props.

### Patterns the visual pass 5 added

- **The typographic commission line** (`components/affiliate/marketplace-card.tsx`).
  The commission is the card's one big number and it is set as type, not boxed in a
  chip: the percentage at `text-display-sm` in `text-brand-700` with tabular
  figures, the word "commission" small beside it at `text-caption`, and one line
  under it with the earning ("You earn ₦2,125 on each sale at full price"). A
  hairline `border-t border-border` separates it from the description. This
  replaces the tinted panel with a "20% commission" chip inside it: a 36px figure
  inside a tinted box competed with the photograph above it, and a chip inside a
  box said the same thing twice. The rule that follows: a tint panel is for a state
  (an alert, a chip, an empty panel), never for a number.
- **The category placeholder** (`components/affiliate/category-visual.ts` and
  `CategoryPlaceholder` in the card). A product with no cover is not a grey block.
  It is the same 16:10 frame, filled with the category's tint, carrying the
  category's Phosphor mark in a 64px white disc and the category's name. The map is
  one typed module: nine categories, one icon and one of the five chromatic tints
  each, fixed per category so Books is the same green on every card. A category the
  map has not been taught still gets a stable answer: the tint is derived from a
  small hash of the category's name, so it is the same on every render, in every
  process, and two products on the same shelf always match. Neutral is the fallback
  only when there is no name to derive from, because a colourless panel is the grey
  block this replaces. The drawing is `aria-hidden`: the card's title is what the
  product is, and the category name is already a chip over a real photograph, so
  the placeholder prints the name instead of repeating it.
- **Price and access on one line.** The price sits left and the access chip right in
  a single `justify-between` row, because those are the two things a person
  compares across cards without reading the rest. The links count stays as plain
  text under them: a third chip in that row would make three competing shapes out
  of two facts and a count.
- **A waiting grid that looks like the grid.** The skeleton card keeps the 16:10
  cover, the two title lines, the vendor line, two description lines, the commission
  block, the price row and the 44px action at the heights the real card draws them,
  so nothing moves when the products land. The cover block pulses on
  `bg-tint-neutral-bg`, not on grey: a waiting grid should read as a grid of
  products rather than a wireframe.
- **Two empty states, because they are two facts.** "No products match these
  filters" is a question with no answer: the soft wash panel, one of the repository
  photographs (`shop-interior.jpg`, `alt=""`), one sentence about what to try, and
  Clear filters. "No products are live yet" is a shop with nothing in it: no
  photograph, no button, one sentence about how a product gets here, because there
  is no filter to clear and a picture of a stocked shop would say otherwise.
- **The toolbar has more air as the screen grows.** The sticky band keeps every
  control it had and gains `xl:py-4`, `xl:gap-6` between the search and the chips
  and `xl:gap-x-5` between the selects, so at 1440 the row breathes instead of
  bunching. The category chips scroll horizontally at 390 as a plain
  `overflow-x-auto` with no gradient mask: a fade over the last chip hides the
  thing the row is for.

---

## 5. Accessibility rules

1. **4.5:1 for text, 3:1 for a boundary or a focus ring.** Both are asserted in
   `lib/design/contrast.test.ts` from the token values, so a token that changes
   into a failing pair fails the test.
2. **The focus ring is always the same:** 2px `--brand-500`, 2px out, in the page
   colour (`.focus-ring`). The offset is what lets it clear 3:1 on every surface.
3. **44px minimum for a control** on a touch layout. 36 is allowed only in a dense
   desktop toolbar.
4. **A status is never colour alone.** A word, and an icon.
5. **One `h1` per page**, and no skipped heading levels: `h1` → `h2` → `h3`.
6. **Every field has a label.** A placeholder is not a label. Help and error text
   are joined into one `aria-describedby`.
7. **Every table has a caption and scoped headers.** A numeric column is right
   aligned and tabular.
8. **Every image has alt text**; a decorative icon is `aria-hidden`.
9. **A chart has a text alternative** with the actual numbers.
10. **Motion is optional.** `prefers-reduced-motion` removes transitions.
11. **A destructive action asks for the word**, and says what cannot be undone.

---

## 6. Copy rules

- **Sentence case everywhere.** Not "Send Payout", not "SEND PAYOUT".
- **A verb on every button:** "Send payout", "Add a product", "Cancel
  withdrawal". Never "OK", "Submit" or "Yes".
- **Say the number.** "₦45,000", "12% of the order total", "within 7 days". If the
  product does not know the number, do not invent one.
- **Say what happened and what happens next.** "The bank rejected the transfer.
  Check the account name and try again."
- **Name the consequence in a confirmation.** "The ₦45,000 returns to your
  available balance."
- **Use the word the person uses.** "Payout", not "disbursement". "Bank account",
  not "beneficiary instrument".
- **Never:** "revolutionary", "seamless", "unlock", "supercharge", "game-changer",
  "empower", "leverage", "cutting-edge".
- **No exclamation marks**, and no emoji.
- **Dates are Lagos dates** in one format: `18 Nov 2026`, `18 Nov 2026, 14:05`.

---

## 7. Guards in the test suite

| Test | What it protects |
| --- | --- |
| `lib/design/contrast.test.ts` | The palette in the CSS equals the palette in the tokens; every pair reaches its minimum; the dark block stays off. |
| `components/ds/design-system.test.ts` | One `h1`; a status carries a word and an icon; the table has a phone shape; the confirmation is locked until the word is typed. |
| `components/ds/tokens-only.test.ts` | No hard-coded hex in a component; no gradient outside `app/globals.css` and `lib/design/tokens.ts`; no shadow outside the three shadow tokens; no emoji in rendered copy. |
| `components/affiliate/charts.test.ts` | Every chart has an accessible name and a real table of the same numbers; the balance ring writes both amounts as text; the KPI grid has no empty cell for seven cards or eight. |
| `lib/design/contrast.test.ts` | Every colour pair at 4.5:1 (3:1 for a control edge and a focus ring); every gradient in the CSS matches its token, stop for stop; every shadow and radius is a Tailwind utility. |
| `components/ds/imagery.test.ts` | Every rendered image carries an `alt` attribute, and every file in `public/images/photography/` is at most 200 KB. |

The style guide at `/design` shows every token with its measured ratio, every
primitive in every state, and every composed component with realistic props. It is
the place to check a change before it reaches a screen.
