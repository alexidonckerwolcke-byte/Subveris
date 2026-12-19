# Subveris technical architecture

Status: December 2026, extension version 1.5.15. Every statement below points to code in this
repository. Numbers marked "synthetic" come from `scripts/benchmark.ts`. See
`benchmark-results.md`, and read its disclaimer first.

## 1. What the system does

Subveris tells a person, or a family, three things about their subscriptions:

1. what they pay,
2. what they actually use, and
3. what they should change.

It is built from four parts:

| Part | Code | Runs on |
|---|---|---|
| Web app | `client/` (React 18, Vite, TanStack Query, shadcn/Tailwind), 64 pages | Browser; static files served by `server.js` on Render |
| Browser extension | `extension/` (Manifest V3; `background.js` 3,030 lines, `content.js` 1,036 lines) | Chrome, Edge, Firefox |
| API | `supabase/functions/api/` (one Deno edge function; `index.ts` 8,946 lines) | Supabase Edge Functions |
| Intelligence engine | `shared/intelligence/` (11 modules, 3,234 lines of TypeScript) | Imported by the API **and** the web app |
| Database | PostgreSQL on Supabase; 51 migrations in `supabase/migrations/` | Supabase |

The intelligence engine is pure TypeScript. It does no input/output and makes no network calls.
The API runs it on the server, and the same code can run in the browser. This is why it can be
unit-tested and benchmarked without a database.

## 2. Data flow

```mermaid
flowchart LR
  subgraph Browser["Person's browser"]
    CS["content.js<br/>presence model, every 5 s<br/>(only on sites of the person's own subscriptions)"]
    BG["background.js<br/>event queue, Gmail scan,<br/>candidate builder"]
    WEB["Web app<br/>(React)"]
  end
  subgraph Google["Google"]
    GM["Gmail API<br/>(gmail.readonly, person's consent)"]
  end
  subgraph Supabase["Supabase"]
    API["Edge function /api"]
    ENG["shared/intelligence<br/>deterministic engine"]
    DB[("PostgreSQL + RLS<br/>subscriptions,<br/>subscription_usage_daily,<br/>subscription_history,<br/>savings_recommendation_actions")]
  end
  LLM["Gemini API<br/>(store: false)"]

  CS -- "active / idle seconds per day,<br/>site origin only" --> BG
  BG -- "POST /extension/usage-sync" --> API
  BG -- "search receipts (13 months, max 50)" --> GM
  GM -- "message text, processed in the extension" --> BG
  BG -- "candidate: service, amount, currency,<br/>frequency, renewal date (person reviews it)" --> WEB
  WEB -- "approve / edit / reject" --> API
  API <--> DB
  API --> ENG
  ENG -- "scores, savings, alerts, price checks" --> API
  API -- "pseudonymous facts, JSON schema" --> LLM
  LLM -- "validated actions" --> API
  API --> WEB
```

### 2.1 Usage measurement (extension)

- `content.js` runs on sites that match one of the person's own subscriptions (`usageTracker.target`).
- Every 5 seconds it classifies the tab as active, idle or background:
  - A focused tab counts as present for up to 15 minutes after the last input.
  - An unfocused but visible window counts for 60 seconds after input.
  - Audible media counts as active.
- It sends whole seconds and the site origin, such as `https://www.netflix.com`. It never sends
  page paths, titles or content.
- `background.js` queues the events, keeps them deduplicated by `eventId` and sends them to
  `/extension/usage-sync`. Values are capped: 3,600 active seconds per event.
- The server stores one row per subscription, user and day in `subscription_usage_daily`:
  - fields: `active_seconds`, `idle_seconds`, `background_seconds`, `sessions`, `manual_sessions`;
  - database checks keep every value between 0 and 86,400.
- Synthetic replay of the real `content.js` in 7 situations: mean absolute error 4.4 minutes per
  situation. The two known errors are part of the design:
  - a forgotten focused tab counts up to 15 minutes;
  - reading in an unfocused window counts only 60 seconds after each input.

### 2.2 Subscription detection in email (extension)

- The person connects Gmail with Google's consent screen, scope `gmail.readonly`.
- The extension searches Gmail with one query:
  - receipts and renewal notices from the last 13 months;
  - keywords in English, Dutch and French;
  - at most 50 messages.
- `buildGmailSubscriptionCandidate` reads the message **inside the extension**. It extracts:
  - service, amount, currency (€, £, $, CA$, A$, CHF, SEK, … and ISO codes),
  - billing frequency (weekly, monthly, quarterly, yearly),
  - renewal date (ISO, day-first and month-first, month names in EN/NL/FR).
- It rejects cancellation notices.
- Only the extracted fields leave the browser, as a *candidate*. Nothing is added until the
  person approves, edits or rejects it.
- Gmail OAuth tokens are encrypted at rest with AES-GCM before they are written to the database
  (`gmail-token-store.ts`, prefix `gmailenc:`). Rows stored before this change are read as before,
  and each is encrypted on its next token refresh.
- Synthetic labelled set of 54 emails:
  - precision 91.7%, recall 100%;
  - version 1.5.14 scored 85% and 51.5%.

### 2.3 Intelligence engine (server and browser)

| Module | Does |
|---|---|
| `usage.ts` | Turns daily rows into evidence: active days (≥60 s), days since last use, 30-day trend, tracking coverage. Usage is never judged before 14 days of tracking (`MIN_TRACKING_DAYS`). Extension data older than 7 days is stale. |
| `catalog.ts` | 47 services with domains, plans and prices. 24 are marked `webTrackable: false` (mainly used in apps or on TVs). |
| `score.ts` | Subscription Intelligence Score, 0–100. Weights: usage frequency 35, cost per use 25, recent activity 20, trend 10, price stability 10. A factor without data is left out and the other weights are re-normalised. With no usage evidence there is no score. |
| `savings.ts` | 10 opportunity types: unused, low use, declining use, duplicate, overlap, cheaper plan, annual billing, student discount, price increase, finish cancellation. `evaluateResult` compares the expected saving with the **confirmed** saving after the person acts. |
| `price.ts` | Price history and plan comparison against the catalog. |
| `alerts.ts` | Renewal, price-rise and unused alerts, following the person's preferences. |
| `family.ts` | Combines family members' subscriptions in one currency, with cent-exact conversion. |
| `plan-value.ts` | "Has Subveris paid for itself?": confirmed savings against the list price of the person's plan. |
| `assistant.ts` | Answers common questions from the person's own data, without an LLM. |
| `portfolio.ts` | Builds all of the above in one pass. Synthetic latency: 4 ms for 5 subscriptions, 200 ms for 200 (median, one year of rows). |

A rule that matters for every number Subveris shows: **missing data never counts as "not used".**
- A service the browser cannot see is never called unused.
- A service tracked for less than 14 days is never called unused.
- In the synthetic simulation the engine made 0 usage claims about the app-first service.

## 3. Use of AI

Subveris does **not** train its own machine-learning models. It uses a large language model
(Google Gemini, through its API) in a narrow, checked way:

| Where | Input | Guard rails |
|---|---|---|
| `GET /recommendations` (Premium and Family only) | The person's active, approved subscriptions:<br>• name, category, price, frequency<br>• the engine's usage evidence (active days, days tracked, data quality) | • Subscriptions are sent as `subscription_1`, `subscription_2`, …, with no user identifiers.<br>• `store: false`.<br>• A JSON schema defines the output.<br>• The prompt treats values as untrusted data.<br>• The app drops any output that names an unknown key, repeats a key or has a confidence outside 0–1.<br>• **Amounts and savings are calculated by the app, never by the model.**<br>• A subscription with fewer than 14 days of data may not be called unused. |
| Assistant fallback | A question that matches none of the built-in intents | Built-in intents are answered by `assistant.ts` without the LLM; the fallback is rate-limited per user (`allowLlmCall`). |

The model name is set in a server variable (`GEMINI_RECOMMENDATION_MODEL`). The key lives only
in Supabase secrets, never in browser code.

## 4. Security and data protection

```mermaid
flowchart TB
  U["Person"] -->|"Supabase Auth (JWT)"| API
  EXT["Extension"] -->|"signed extension session,<br/>renewed with an opaque token"| API
  API -->|"service role,<br/>user_id checked on every query"| DB[("PostgreSQL<br/>row-level security")]
  API -->|"AES-GCM"| SEC["Encrypted tokens:<br/>Gmail, marketing integrations"]
  ADM["Administrator"] -->|"admin check (admin-auth.ts)"| MKT["Marketing tools<br/>(separate from the user dashboard)"]
```

- **Authentication**:
  - The web app uses Supabase Auth.
  - The extension uses signed, short-lived sessions (`extension-session.ts`) and never sends an
    expired token.
- **Authorisation**: row-level security is enabled in 21 migrations, and every API query filters
  on the authenticated `user_id`.
- **Encryption**:
  - In transit: TLS on all connections.
  - At rest: AES-GCM for third-party OAuth tokens (Gmail, marketing integrations).
  - Postgres storage encryption is provided by Supabase.
- **Data minimisation**:
  - Usage leaves the browser as daily totals per subscription. It never includes browsing history.
  - Email content is read in the extension. Only the fields of a candidate that the person
    approves are stored.
- **Rights of the person**:
  - `GET /account/export` exports their data.
  - `DELETE /account` deletes the account. Usage rows are removed with their subscriptions (`ON DELETE CASCADE`).
  - Gmail can be disconnected, which revokes the token at Google.
- **Payments**: Stripe Checkout. Subveris never sees card numbers.
- **Not yet done** (see `trl-roadmap.md`, WP4):
  - Google's CASA security assessment, needed for public use of the restricted `gmail.readonly` scope.
  - A formal DPIA.
  - An external penetration test.

## 5. Quality controls

- 837 automated tests in 92 files (`npx vitest run`, December 2026). They cover:
  - the engine;
  - the API helpers;
  - the extension's detection code (`tests/gmailDetection.test.ts`);
  - token encryption (`tests/gmailTokenStore.test.ts`);
  - a replay of the tracker (`scripts/benchmark/tracker-scenarios.test.ts`).
- Type checks: `tsc` for the web app and shared code; `deno check` for the API.
- The build checks SEO pages and machine-readable files (`llms.txt`, `llms-full.txt`).
- `npx tsx scripts/benchmark.ts` reproduces every number in `benchmark-results.md`.

## 6. Known technical limits

- Use outside the browser (TV apps, phone apps) is invisible. The synthetic simulation shows the
  effect on "not used" advice:
  - all use in the browser: precision 100%;
  - half of use elsewhere: 87.8%;
  - 90% of use elsewhere: 57.7%.
  - This is the main research question; see WP2.
- Email detection is tested on synthetic emails only, and Gmail is the only provider.
  - Three false suggestions remain: a one-off ride receipt, a bank statement and a parking fine.
  - These come from unknown senders, which are kept so that new services are not missed.
- Currency conversion uses fixed rates (`money.ts`), not live rates.
- No real-user accuracy data exists yet. `pilot-protocol.md` describes how it will be collected.
