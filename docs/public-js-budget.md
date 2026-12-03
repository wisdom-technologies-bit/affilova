# Public JavaScript, measured

The Feature Standards budget is under 200 KB gzipped of first-load JavaScript on a
public page. This file records what the public pages ship, what each piece is, and
what is still over the line. Every number is `gzip -9` of the files the built HTML
references in `<script src>`, measured on the branch `feat/homepage`.

The measurement is the same one `scripts/design-review/size.mjs` takes: parse the
built HTML, add up the referenced chunks, and subtract nothing. The `nomodule`
polyfill chunk (about 38 KB) is counted in the totals below and named separately,
because a browser from the last five years never downloads it.

## Before and after

| Route | Before | After | Change |
| --- | --- | --- | --- |
| `/` | 319.2 KB | 267.9 KB | -51.3 KB |
| `/pricing` | 328.0 KB | 324.1 KB | -3.9 KB |
| `/for-vendors` | 316.0 KB | 267.9 KB | -48.1 KB |
| `/for-affiliates` | 316.0 KB | 267.9 KB | -48.1 KB |
| `/about` | 313.7 KB | 267.6 KB | -46.1 KB |

"Before" is a clean `origin/main` build on the same machine, measured the same way.
Modern-browser totals, with the `nomodule` polyfill excluded, are about 38 KB lower
again: `/about` is 229 KB.

## What the 267 KB on /about is

| Piece | Size | Where it comes from |
| --- | --- | --- |
| React DOM and the React runtime | 118.8 KB | `react-dom` 19.3.1, unavoidable for any interactive page |
| Sentry's browser client | 60.5 KB | `@sentry/nextjs`, initialised in `instrumentation-client.ts`; split across two chunks |
| Next.js app router runtime | 60.5 KB | `layout-router`, `client-page`, `error-boundary`, the router's own code |
| `nomodule` polyfill | 38.6 KB | Next's legacy-browser bundle; never fetched by a modern browser |
| Tailwind's compiled CSS is not counted here | 0 KB | it is CSS, not JavaScript |

What is no longer in it, and was 48 KB of the 313 KB:

* **The whole icon set.** `components/ds/icons.ts` is a barrel of 75 Phosphor icons.
  A client component that imported one icon put all 75 in a chunk every public page
  loaded, because a barrel is one module and a bundler cannot split it per caller.
  `components/ds/icon-base.ts` now holds the factory and
  `components/ds/icons-client.ts` builds the nine icons the public islands need, so
  a public page ships those nine. The dashboards keep importing the barrel, where
  most of the set is used anyway.
* **The token table.** `app/global-error.tsx` imported `lib/design/tokens.ts` to read
  seven colours. `global-error` is part of every route's client graph, so the whole
  palette shipped everywhere. It now carries the seven literals, and
  `components/ds/tokens-only.test.ts` fails if one drifts from its token.

## What is left, and why

`/about` at 229 KB modern is 29 KB over the 200 KB budget. The gap is Sentry. With
the client removed the same page is about 168 KB, under the budget, so the budget is
reachable; it is a product decision, not a code problem:

1. **Load Sentry only where it earns its place.** `instrumentation-client.ts` is the
   documented entry point and it runs on every page, including a marketing page whose
   only interaction is an accordion. Moving to `@sentry/nextjs`'s lazy client (or
   initialising on first interaction) would take the 60 KB off the public pages and
   keep it on the dashboards. The owner asked that Sentry's initialisation and
   reporting not be changed in this pass, so it is reported rather than changed.
2. **Nothing else in the 267 KB is public-only.** The remaining framework cost is
   Next's app router, which is the cost of the architecture.
3. **`/pricing` is the one page still near the ceiling** at 285 KB modern, because its
   calculator is a client component that renders its default scenario on the server.
   Lazy-loading it would break "the calculator is complete before any script runs",
   which `tests/public-pages.test.ts` asserts, so it stays.
