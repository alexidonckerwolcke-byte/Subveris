# Subveris benchmark results

Generated 2026-12-19T14:22:38.248Z from commit `8ecd817b` with `npx tsx scripts/benchmark.ts`.
Machine: Intel(R) Xeon(R) Processor, 4 cores, Node v22.23.5.

> **Read this first.** These numbers come from synthetic test data and simulations written by the
> Subveris team. They show that the methods work as designed and track engineering progress. They
> are **not** measurements on real users. Real-world accuracy will be measured in the pilot
> (see `pilot-protocol.md`).

## 1. Subscription detection in email (synthetic, labelled)

54 labelled emails (33 subscription receipts or renewal notices, 21 other emails) in EN, NL, FR, in `scripts/benchmark/fixtures/gmail-receipts.ts`.
Baseline: the extension at commit `8ecd817b` (version 1.5.14). Current: this commit.

| Measure | Baseline (1.5.14) | Current |
|---|---|---|
| Precision (suggestions that are real subscriptions) | 85% | 91.7% |
| Recall (subscription emails found) | 51.5% | 100% |
| F1 | 64.1% | 95.7% |
| Service name right (of found) | 88.2% (15/17) | 97% (32/33) |
| Amount right | 100% (17/17) | 100% (33/33) |
| Currency right | 82.4% (14/17) | 100% (33/33) |
| Billing frequency right | 64.7% (11/17) | 100% (31/31) |
| Renewal date right | 66.7% (8/12) | 100% (21/21) |

Recall by language (current): EN 100%, NL 100%, FR 100%.
False suggestions by language (current): EN 2 of 12, NL 1 of 5, FR 0 of 4.

Scan window. Baseline: the 10 newest messages in the inbox, no search. Current: Gmail search: receipts and renewal notices from the last 13 months (EN/NL/FR keywords), up to 50 messages.

Remaining errors (current):
- `en-icloud`: service: got "Apple", expected "iCloud"
- `neg-uber-trip`: false suggestion "Uber"
- `neg-bank-statement`: false suggestion "Your Bank"
- `neg-nl-boete`: false suggestion "Stad"

Limits: the emails were written by the team that wrote the detector, after looking at its code.
Expect lower numbers on real inboxes.

## 2. Usage measurement in the browser (simulated behaviour)

The real `extension/content.js` replayed in jsdom with a simulated clock. The "truth" column is
our definition of real use in each situation.

| Situation | Truth (min) | Measured (min) | Error (min) |
|---|---|---|---|
| Watching a video in a focused window, no input | 40 | 40 | 0 |
| Browsing with regular clicks and scrolling | 20 | 20 | 0 |
| Reading one page for 12 minutes without input | 12 | 12 | 0 |
| Left the computer with the tab open and focused | 0 | 15 | +15 |
| Tab open in the background, nothing playing | 0 | 0 | 0 |
| Music playing in a background tab | 30 | 30 | 0 |
| Reading in a visible but unfocused window, input every 5 minutes | 20 | 4 | -16 |

Mean absolute error: 4.4 min per situation. Total: 121 min measured for 122 min of real use.
Known by design: a forgotten focused tab counts up to 15 minutes; a visible but unfocused
window counts only 60 seconds after each input.

## 3. Engine latency

`buildPortfolioIntelligence` (usage, scores, price, savings, alerts) with a year of usage rows.

| Subscriptions | Usage rows | Median (ms) | p95 (ms) |
|---|---|---|---|
| 5 | 727 | 3.58 | 5.22 |
| 20 | 2926 | 13.28 | 15.84 |
| 50 | 7303 | 35.88 | 41.04 |
| 200 | 29348 | 199.79 | 221.07 |

## 4. Simulation: "not used" advice when use happens outside the browser

Assumptions: 600 synthetic users × 6 subscriptions
(web-trackable: Netflix, Disney Plus, YouTube Premium, ChatGPT Plus, Canva Pro; app-first: Duolingo),
60 days observed. Profiles: 30% abandoned (never used in the last 60 days), 20% rare (2-8% of days), 50% regular (15-80% of days). Truth: a subscription should be flagged "not used" when it had 0 real use days in the last 30 days.
Observation: the extension sees a real use day only when that day's use happened in the browser; each use day is off-browser with the stated share.

Precision, recall and wrong flags count the web-trackable subscriptions only.

| Use outside the browser | "Not used" flags | Precision | Recall | Wrong flags per 100 users | Low-use flags on regular use |
|---|---|---|---|---|---|
| 0% | 1029 | 100% | 100% | 0 | 0% |
| 25% | 1078 | 95.5% | 100% | 8.2 | 5.7% |
| 50% | 1172 | 87.8% | 100% | 23.8 | 28% |
| 75% | 1367 | 75.3% | 100% | 56.3 | 69.1% |
| 90% | 1783 | 57.7% | 100% | 125.7 | 91.6% |

App-first services: the engine made 0 usage-based flags on them in every row
(230 of them were truly unused). It does not judge use it cannot see,
so it misses those savings instead of giving wrong advice.

This is the open research problem behind work package 2: browser-only measurement is exact when
all use is in the browser, and its advice degrades as use moves to TV and phone apps.
