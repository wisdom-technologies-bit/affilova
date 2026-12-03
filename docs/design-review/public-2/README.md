# public-2: the rebuilt front page, and the three swapped pages

Captured against the production build with
`node scripts/design-review/capture-public-2.mjs` (Chrome, headless, on
`http://localhost:3000`). Nothing here was saved that had not passed the same
checks the dashboard pass uses: Inter loaded and no serif fallback, every image
complete with a real width, no console error, no horizontal overflow, no contrast
failure, no layout shift.

| File | What it shows |
| --- | --- |
| `home--1440x900.png` | the front page above the fold at 1440 |
| `home--1024x768.png` | above the fold at 1024 |
| `home--768x1024.png` | above the fold at 768 |
| `home--390x844.png` | above the fold on a phone |
| `home--full.png` | the whole page at 1440 |
| `home-390-full.png` | the whole page at 390 |
| `home-faq-open.png` | one FAQ answer open |
| `home-menu-open.png` | the phone menu open |
| `how-it-works--*`, `about--*`, `contact--*` | the three pages that moved into the public shell, at four widths and full page at 1440 |

Two things are missing and cannot be photographed here:

* **the marketplace strip with products.** The sandbox has no database, so the
  public listing returns nothing and the strip is absent, which is the behaviour
  the page is built for. `tests/public-home.test.ts` covers the state with
  products (six, from a mocked read) and the state with none.
* **a serif fallback.** The check that Inter loaded runs on every capture and
  passed on all of them.
