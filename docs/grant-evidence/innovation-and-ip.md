# Innovation and intellectual property

Status: December 2026. This document separates three things:
- what Subveris does today, with code references;
- what is new about it;
- what is still a research question.

Claims about other products are kept general on purpose: they must be checked before they go
into an application.

## 1. The problem in one paragraph

Most subscription tools start from **payments**, read from a bank feed or receipts. A payment
says what someone pays. It says nothing about whether they still use what they pay for, and that
is the question that decides whether to cancel. Asking people to log their use by hand does not
last. Subveris measures **use** directly, links it to **payments**, and turns both into advice
that states its evidence.

## 2. What is technically new in Subveris today

### 2.1 Evidence-gated usage measurement

- **What it is.** A presence model in the browser extension (`extension/content.js`):
  - every 5 seconds it classifies a subscription's tab as active, idle or background;
  - input, focus, visibility and audible media are combined;
  - only the site origin and daily seconds leave the browser.
- **What is new.**
  - The engine keeps "no data" separate from "no use" (`shared/intelligence/usage.ts`):
    - it needs 14 days of tracking before it judges use (`MIN_TRACKING_DAYS`);
    - it treats extension data older than 7 days as stale;
    - it never calls a service unused when the catalog marks it as mainly used outside the browser.
  - 24 of the 47 catalog services carry this flag.
- **Evidence (synthetic).**
  - Replay of the real `content.js` in 7 situations: mean absolute error 4.4 minutes per situation.
  - Simulation of 600 users: when all use is in the browser, "not used" advice has 100% precision
    and 100% recall.
  - The engine made 0 usage claims about the app-first service.

### 2.2 Explainable value score with missing-data handling

- **What it is.** The Subscription Intelligence Score, 0–100 (`shared/intelligence/score.ts`).
  Five published factors and weights: usage frequency 35, cost per use 25, recent activity 20,
  trend 10, price stability 10.
- **What is new.**
  - A factor without data is left out and the remaining weights are re-normalised. With no usage
    evidence the score is not produced at all.
  - Every score can be traced to its inputs and shown to the person.
- **Why it matters.** A person can see *why* a subscription scores low, and the system does not
  invent a value when it has no evidence.

### 2.3 Closed-loop savings verification

- **What it is.**
  - `shared/intelligence/savings.ts` creates opportunities of 10 types: unused, low use,
    declining use, duplicate, overlap, cheaper plan, annual billing, student discount,
    price increase, finish cancellation.
  - Each has an expected monthly saving.
  - When the person acts, `evaluateResult` checks the subscription later and records the
    **achieved** saving. A saving counts only when the subscription is cancelled or its price
    has dropped.
- **What is new.**
  - The product reports confirmed savings, not promised savings.
  - `plan-value.ts` compares confirmed savings with the price of the person's Subveris plan, so
    the "has it paid for itself" claim can be checked.

### 2.4 Multilingual on-device email detection

- **What it is.** `buildGmailSubscriptionCandidate` in `extension/background.js` reads receipts
  in English, Dutch and French inside the extension. It extracts service, amount, currency,
  billing frequency and renewal date, and rejects cancellation notices.
- **What is new.** Email content is processed in the browser. Only the extracted fields of a
  candidate leave it, and nothing is saved until the person approves.
- **Evidence (synthetic, 54 labelled emails).** Precision 91.7% and recall 100%, against 85% and
  51.5% for version 1.5.14. Currency, frequency and renewal date are 100% right on found emails.

### 2.5 Constrained use of a language model

- **What it is.** Gemini writes advice text for Premium and Family users
  (`server/gemini-recommendations.js`).
- **What is new in how it is used.**
  - The model receives pseudonymous subscription keys and the engine's usage evidence. It never
    receives user identifiers.
  - Its output must match a JSON schema, and invalid items are dropped.
  - **The app computes every amount.** The model is told not to state money or percentages.
  - It may not call a subscription unused when the engine says there is too little data.
- **Honest limit.** This is careful engineering around a third-party model, not a new AI model.
  Subveris trains no models of its own.

## 3. What is *not* new (stated so reviewers do not have to find it)

- Subscription tracking dashboards, renewal reminders, family sharing and cancellation guides
  exist in many products.
- Reading receipts from email is an existing technique. The new part is doing it in the browser,
  in three languages, with the person's review.
- The web stack (React, Supabase, Deno, Stripe) is standard.

## 4. Research questions the grant would fund

These are open problems. Today's code does not solve them.

1. **Use outside the browser (WP2).**
   - Simulation shows "not used" precision falls from 100% to 87.8% when half of use happens on
     TV or phone apps, and to 57.7% at 90%.
   - Question: can sparse signals estimate off-browser use well enough to keep advice precision
     above 90%? Candidate signals:
     - streaming "continue watching" activity the person exports;
     - mobile screen-time exports the person shares;
     - a short weekly check-in;
     - billing and household patterns.
   - The method must keep the person in control, with no hidden tracking.
2. **On-device multilingual extraction (WP3).**
   - The rule-based detector works on synthetic emails.
   - Question: does a small model that runs in the browser beat it on real, messy receipts in
     Dutch, French, German and English, at a size an extension can ship, with no email content
     sent to a server?
3. **Validated advice (WP1).**
   - Question: does advice built on usage evidence lead to more *confirmed* savings, and fewer
     regretted cancellations, than advice built on payments alone? This needs a real pilot (see
     `pilot-protocol.md`).

## 5. Intellectual property position

| Asset | Protection today | Note |
|---|---|---|
| Source code (extension, engine, API, web app) | Copyright, owned by the author(s) | **The GitHub repository `alexidonckerwolcke-byte/Subveris` is public.** The code is therefore not a trade secret, and the published methods count as prior art against any later patent on them. Decide soon whether to make the repository private. |
| Engine rules, weights, thresholds | Copyright in the code; published in the repo | Same as above. |
| Service catalog (47 services, prices, domains, plans) | Database right may apply (EU sui generis right) if the investment in collecting it is substantial | Prices are taken from public pages and dated (`checkedAt`). |
| Labelled email set and benchmark (`scripts/benchmark/`) | Copyright | Synthetic: no personal data. |
| Brand "Subveris" | Unknown | Not checked: no trademark search or filing has been found in the repository. |
| Patents | None filed | Patentability of software methods in the EU is narrow, and the public repository has already disclosed the current methods. Patent advice is needed before WP2/WP3 results are published. |

**Third-party dependencies.** All dependencies come from npm and Deno. Before an application,
run a licence report, for example with `npx license-checker --summary`. It has not been run for
this document.

**Recommended actions.**
1. Decide whether to make the repository private.
2. Search for and register the trademark (Benelux BOIP or EU EUIPO).
3. Keep WP2/WP3 methods private until an IP decision is made.
4. Record who wrote the code and that the company owns it (an assignment from the founder to the
   legal entity once it exists).
