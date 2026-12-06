# Search

The command palette, and the plain-English row inside it.

Search is one box in the topbar of every dashboard. It finds pages and actions
without asking the server, and it finds the caller's own records by asking the
server. Nothing else in the product changes because it exists.

- [What it does](#what-it-does)
- [Where the code is](#where-the-code-is)
- [How a query is answered](#how-a-query-is-answered)
- [Permissions](#permissions)
- [What a source may return](#what-a-source-may-return)
- [The 250 ms budget](#the-250-ms-budget)
- [Ranking](#ranking)
- [Recent searches](#recent-searches)
- [Plain English into filters](#plain-english-into-filters)
- [The Groq key](#the-groq-key)
- [Privacy and logs](#privacy-and-logs)
- [Keyboard and accessibility](#keyboard-and-accessibility)
- [The migration](#the-migration)
- [Tests](#tests)
- [Known limits](#known-limits)

## What it does

Press the trigger in the topbar, `Ctrl+K` (`⌘K` on a Mac), or `/` when focus is
not in a field. The palette opens with three lists: what you used recently, the
pages this dashboard has, and the actions that exist on it. Type two characters
and it also asks the server for your own records, one request per source, in
parallel.

It never invents a result. Every row is a page that exists, an action wired to a
screen that exists, or a record the caller is allowed to read.

## Where the code is

| File | What it is |
| --- | --- |
| `components/search/search-entry.tsx` | The trigger and the palette, and the three shortcuts that open them |
| `components/search/search-trigger.tsx` | The topbar button; the shortcut hint is filled after mount, and its space is reserved |
| `components/search/palette.tsx` | The stateful half: debounce, cancellation, history, the AI row |
| `components/search/palette-view.tsx` | The drawn half: every state is a prop, so each one is render-tested |
| `lib/search/registry.ts` | Pages and actions per host, derived from the shell's own navigation |
| `lib/search/rank.ts` | Ranking, as a pure function |
| `lib/search/sections.ts` | Registry + server groups + history into the sections the palette draws |
| `lib/search/recent.ts` | The local history in `localStorage` |
| `lib/search/queries.ts` | The federated run: which sources, in parallel, under a budget |
| `lib/search/actions.ts` | `searchAction` and `interpretSearchAction` |
| `lib/search/nl2filter.ts` | The screen registry, the prompt and the Zod schemas |
| `lib/search/groq.ts` | The Groq transport, with `fetch` and `sleep` injected |

## How a query is answered

1. The palette trims the query and waits 150 ms, so a fast typist costs one
   request and not one per key.
2. `searchAction` authenticates, checks the rate limit, then runs every source the
   caller's roles unlock, in parallel.
3. Each source calls one SQL function with the caller's own id. The function
   filters by that id, or by a role the caller actually holds, and returns at most
   five rows.
4. The palette groups what came back, in the catalogue's order, and draws it under
   the pages and actions.
5. A request that is superseded is thrown away by a sequence number, never
   rendered: a slow answer to an old query cannot replace a fast answer to the
   current one.

## Permissions

The browser never sends an owner id, so there is no id to get wrong. `searchAction`
takes the actor from the session and passes it to SQL as `p_actor`; every function
checks it again.

| Source | Function | Roles |
| --- | --- | --- |
| Marketplace | `search_marketplace_products` | affiliate |
| My links | `search_my_links` | affiliate |
| My products | `search_my_products` | vendor |
| My sales | `search_my_sales` | vendor |
| My affiliates | `search_my_affiliates` | vendor |
| My purchases | `search_my_purchases` | any signed-in person (their own rows) |
| People | `search_admin_users` | admin, support |
| Orders | `search_admin_orders` | admin, support, finance |
| Withdrawals | `search_admin_withdrawals` | admin, finance |
| Products in review | `search_admin_products` | admin, moderator |
| Disputes | `search_admin_disputes` | admin, support, finance |

A person without the role gets an empty array, not an error: a probe cannot learn
what exists by watching for a refusal.

## What a source may return

Four fields, and no more: an id, a title, a subtitle and a link. The mapper copies
only those, so a column added to a table tomorrow cannot leak through it.

- Never an address, a token, a code or a link containing one. The one place an
  address appears at all is the admin people search, and it is masked inside SQL
  before it leaves the database: `•••@example.com`.
- A body carries an order number, an amount or a product title, the same rule the
  notification bodies follow.

## The 250 ms budget

Each source has 250 ms (`SOURCE_BUDGET_MS` in `lib/search/queries.ts`). A source
that misses it is skipped and named in the answer, and the palette says so:
"4 results. Some sources did not answer in time." A source that errors is skipped
the same way, and logged by name only.

The budget is per source and the sources run in parallel, so one unhappy table
costs 250 ms, not 250 ms times the number of sources.

## Ranking

`lib/search/rank.ts`, three passes:

1. **Text.** An exact title beats a prefix (including a word that starts inside the
   title) beats a match inside a word beats a fuzzy subsequence, so `prds` finds
   "Payout details". A query that matches nothing is dropped, not ranked last.
2. **Frecency.** How often, decayed by how long ago: a half-life of 14 days. A
   habit outranks a one-off; last year's habit does not outrank this week's.
3. **The section you are in.** At the same tier and the same frecency, the page you
   are already on comes first.

Ties break by the source's own order and then by id, so the same query always
gives the same list. The history is not used for "Recent": that list is what you
used, in the order you used it.

## Recent searches

`localStorage`, per person and per host (`affilova.search.recent:<host>:<userId>`),
at most 50 entries. A corrupt value is an empty list, never an error, and a blocked
store is swallowed: the palette must open either way. "Clear recent searches"
empties it and says so in the live region.

Nothing about the history leaves the browser. The server never learns what anybody
searched for, which is also why there is no search audit row.

## Plain English into filters

Type a sentence ("ebooks with commission over thirty percent") and a fourth list
appears: the filters the model understood, as chips, each one removable, and a
**Show results** button. The model never navigates on its own.

Only screens whose filters already exist as URL parameters are registered
(`NL_SCREENS` in `lib/search/nl2filter.ts`):

| Screen | Filters |
| --- | --- |
| Affiliate marketplace | `q`, `category`, `min` (basis points, 0 to 8000), `sort` |
| Merchant products | `status` |
| Admin transactions | `tab`, `q`, `status`, `from`, `to` |

The answer is JSON, parsed and then validated by that screen's Zod schema. Unknown
keys are dropped; a value out of range or of the wrong type fails the whole
interpretation, and the palette falls back to a plain search with one sentence
saying so. A filter the screen cannot apply is never applied.

The sentence is sent inside a `<sentence>` block and the instructions say it is
data. A sentence that tries to instruct the model is still just a sentence, and the
answer is validated whatever it says.

## The Groq key

Optional, and off by default. With no `GROQ_API_KEY` the AI row is not drawn and
nothing else changes: pages, actions and database results all still work.

| Variable | What it is |
| --- | --- |
| `GROQ_API_KEY` | A key from console.groq.com |
| `GROQ_MODEL` | A model that supports JSON output. Defaults to `openai/gpt-oss-20b` |

The default was checked against Groq's published model list on **6 December 2026**
(https://console.groq.com/docs/models), where `openai/gpt-oss-20b` is listed as a
production model. The request uses `response_format: {"type": "json_object"}`. Strict
schema mode (`json_schema` with `strict: true`) is documented as available on only
some models, so this app does not rely on it: the reply is validated with Zod
either way, and a model that answers valid JSON of the wrong shape is a failure,
not a result.

The transport (`lib/search/groq.ts`) posts to
`https://api.groq.com/openai/v1/chat/completions` with a 4 second timeout and
exactly one retry, for a 429 or a 5xx only. A timeout is not retried: four seconds
twice is eight, and somebody is watching a palette.

To turn it on in Vercel: Project, Settings, Environment Variables, add both, then
redeploy. Nothing else needs to change, and removing the key turns it back off.

## Privacy and logs

- No search query is written to `audit_log`, to `notifications`, or to any other
  table. What somebody types in a search box is not a business event.
- `search_ai` logs the outcome class, the latency, the attempt count and the
  screen. Never the sentence, never the reply, never the key.
- `search_source_failed` logs the source's name. Never the query.
- The history lives in the browser and is never sent anywhere.
- Two rate limits: 60 searches a minute per person, and 20 plain-English
  interpretations an hour. A limiter outage allows rather than denies: this is a
  read.

## Keyboard and accessibility

| Key | What it does |
| --- | --- |
| `Ctrl+K` / `⌘K` | Open or close the palette |
| `/` | Open it, when focus is not in a field |
| `↑` `↓` | Move between rows |
| `Enter` | Open the row |
| `Esc` | Close, and put focus back where it was |

The input is a combobox and the list is a listbox: cmdk wires
`aria-activedescendant`, and `shouldFilter` is off so ranking is ours and not a
second, quieter scorer. The result count is announced in a polite live region. The
trigger is a button with an accessible name at every width, and the shortcut is
advertised with `aria-keyshortcuts`. Below `sm` the palette is a full-screen sheet;
the rows keep a 44 px target.

## The migration

`supabase/migrations/20261206000200_search.sql`, run in order with
`20261206000100_notifications.sql`:

1. `public.search_query(text)`: one normaliser, so every source compares the same
   trimmed, whitespace-collapsed, 64-character string.
2. `public.search_holds_role(uuid, app_role[])`: the single role check.
3. Eleven source functions, each `SECURITY DEFINER`, `SET search_path = ''`,
   revoked from `public`, `anon` and `authenticated`, granted to `service_role`.
4. An `app_migrations` row.

The fuzzy comparison is `word_similarity(v_q, x) >= 0.45`, written out rather than
using the `%` operator: the operator reads its threshold from a session setting, so
the same query could answer differently on two connections. There are no new
indexes, because every function filters by ownership first and those columns are
already indexed.

`supabase/verify/20261206000200_search_verify.sql` checks the structure, and
`supabase/tests/search_test.sh` proves the behaviour on a throwaway database.

## Tests

| Where | What it covers |
| --- | --- |
| `lib/search/rank.test.ts` | Tiers, frecency, the section boost, stable ties, the cap |
| `lib/search/recent.test.ts` | Corrupt values, the cap, a blocked store, clearing |
| `lib/search/sections.test.ts` | Recent only when empty, dead rows dropped, group order |
| `lib/search/queries.test.ts` | Which roles unlock which sources, the actor's own id, the budget, failure |
| `lib/search/nl2filter.test.ts` | The prompt, the schemas, unknown keys, out-of-range values, chips |
| `lib/search/groq.test.ts` | 200, 429 then 200, 429 twice, 500, 400, timeout, malformed, transport failure |
| `lib/search/actions.test.ts` | Auth, strict input, rate limits, the AI row with and without a key |
| `components/search/palette-view.test.ts` | Every state, the live region, the chips and the disclosure |
| `components/search/search-trigger.test.ts` | The accessible name, the shortcut, the reserved hint |
| `supabase/tests/search_test.sh` | Role scoping, ownership, literal wildcards, order, the cap, masking, privileges, rollback |

Run the harness with `bash supabase/tests/search_test.sh`. It needs a local
Postgres and creates, then drops, `affilova_search_test`.

## Known limits

- The marketplace row links to `/marketplace?q=<title>`: there is no per-product
  affiliate page to link to.
- My links, my sales, my affiliates and admin withdrawals link to their screens, not
  to a row, because those screens have no per-row address.
- Recent history is per browser. A second device starts empty.
- The plain-English row reads one sentence into the filters of one screen. It does
  not answer questions, and it does not choose a screen for you.
- `admin_products` searches only products waiting for review, which is the queue a
  reviewer actually looks through.
