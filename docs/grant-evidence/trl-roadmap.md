# Technology readiness and roadmap (18–24 months)

Status: December 2026. TRL levels follow the EU Horizon definitions. Planning numbers in this
document (months, person-months, targets) are **proposals** for the founder to confirm. They are
not results.

## 1. Where Subveris stands today

| Component | TRL now | Evidence | What is missing for the next level |
|---|---|---|---|
| Web app, API, intelligence engine | 5 | Live at subveris.com. 849 automated tests pass. Engine handles 200 subscriptions in 200 ms (synthetic). | Measured use by real people over time (pilot). |
| Browser usage measurement | 4–5 | The real `content.js` replayed in 7 situations: mean absolute error 4.4 min (synthetic). | Accuracy against real behaviour (pilot diary or screen-time comparison). |
| Email detection (EN/NL/FR) | 4 | 54 synthetic labelled emails: precision 91.7%, recall 100%. | Real receipts. Google CASA assessment for public `gmail.readonly` use. |
| Use outside the browser | 2–3 | Problem shown in a simulation: precision of "not used" advice falls to 57.7% at 90% off-browser use. | A method (WP2). |
| On-device extraction model | 2 | Concept only. | Data, model, tests (WP3). |

**Overall: TRL 4–5.** The EIC Accelerator expects TRL 6 or more at application. The plan below
reaches TRL 6 with a real pilot first. The VLAIO starter grant fits that step: a fixed €50,000 for
a proof of concept or proof of business. The EIC application follows once pilot data exists.

## 2. Work packages

```mermaid
gantt
  dateFormat  YYYY-MM
  axisFormat  %b %y
  title Proposed timeline (month 1 = grant start)
  section WP1 Validation
  Pilot setup, consent, ethics        :wp1a, 2027-03, 2M
  Pilot 1 (Belgium, 30-50 people)     :wp1b, after wp1a, 4M
  Pilot 2 (larger, paying users)      :wp1c, 2027-12, 6M
  section WP2 Off-browser use
  Signals study and data collection   :wp2a, 2027-05, 4M
  Estimation method + evaluation      :wp2b, after wp2a, 6M
  section WP3 On-device extraction
  Real receipt set (consented)        :wp3a, 2027-07, 3M
  Small model, browser runtime        :wp3b, after wp3a, 6M
  section WP4 Scale and security
  Google CASA + DPIA + pen test       :wp4a, 2027-04, 6M
  More countries, providers, load     :wp4b, 2027-11, 9M
```

### WP1: Validation with real people (months 1–18)

- **Goal.** Measure in real use how accurate Subveris is and whether its advice saves money.
- **Tasks.**
  1. Run the pilot in `pilot-protocol.md`: informed consent, recruitment, onboarding, weekly
     check-ins, exit interview.
  2. Add privacy-safe event logging (proposed in the protocol):
     - candidates shown, approved, edited, rejected;
     - advice shown and acted on;
     - confirmed savings.
  3. Compare measured use with a ground truth: a short weekly self-report, plus optional phone
     screen-time exports.
  4. Report the results with confidence intervals.
- **Deliverables.** Pilot report 1 (month 7) and pilot report 2 (month 18), each with an
  anonymised dataset kept under the consent terms.
- **KPIs (targets to confirm).**
  - At least 30 participants finish pilot 1.
  - Email detection precision of at least 85% on real inboxes, measured by approve/reject.
  - Browser usage error within ±20% of self-report for browser-first services.
  - At least 60% of "not used" advice confirmed as right by the person.
  - Median confirmed saving per participant reported, with no target set before data exists.

### WP2: Estimating use outside the browser (months 3–14)

- **Goal.** Keep "not used" advice precise when part of the use happens on TVs and phones.
- **Tasks.**
  1. List the signals a person can share on purpose: streaming viewing history exports, mobile
     screen-time exports, a 10-second weekly check-in, household members on a family plan.
  2. Build a method that combines browser evidence with those signals and gives a calibrated
     probability that a subscription is unused. It must state when evidence is too weak.
  3. Evaluate it first in the existing simulation (`scripts/benchmark.ts`, section 4), then on
     WP1 pilot data.
- **Deliverables.** Method report; code in `shared/intelligence/`; updated benchmark.
- **KPIs.**
  - "Not used" precision of at least 90% at 50% off-browser use. Synthetic baseline today: 87.8%.
  - Recall above 70%.
  - Calibration error reported.

### WP3: On-device multilingual extraction (months 5–14)

- **Goal.** Detect subscriptions in real receipts in NL, FR, DE and EN without sending email
  content to a server.
- **Tasks.**
  1. Build a consented, anonymised receipt set from pilot participants: they forward chosen
     receipts, with amounts kept and personal data removed.
  2. Compare the current rules with a small model that runs in the browser (WebAssembly or WebGPU).
  3. Ship the better one behind a switch, and keep the rules as a fallback.
- **Deliverables.** Real receipt benchmark; model, or a decision not to use one, with the reasons.
- **KPIs.**
  - F1 of at least 90% on real receipts in 4 languages.
  - Extension size growth of 15 MB or less.
  - Extraction time of 200 ms or less per email on a mid-range laptop.

### WP4: Scale, security and compliance (months 2–24)

- **Goal.** Make Subveris safe and allowed to run for many users in several countries.
- **Tasks.**
  1. Complete Google's restricted-scope verification and CASA security assessment for
     `gmail.readonly`. Until it passes, the Gmail feature is limited to test users.
  2. Write a DPIA and records of processing; review the retention periods.
  3. Commission an external penetration test and fix its findings.
  4. Add live currency rates and more catalog countries.
  5. Run load tests of the API and engine.
- **KPIs.**
  - CASA passed.
  - DPIA approved.
  - 0 open high-severity pen-test findings.
  - Engine median below 250 ms for 200 subscriptions in production.

## 3. Milestones

| Month | Milestone | TRL |
|---|---|---|
| 2 | Pilot protocol and consent approved; logging live | 5 |
| 7 | Pilot 1 report: real accuracy of detection and usage measurement | 6 (browser use, email detection) |
| 10 | Google CASA assessment passed | — |
| 14 | WP2 method and WP3 model evaluated on real data | 5–6 (off-browser, on-device) |
| 18 | Pilot 2 report with paying users | 6–7 |
| 24 | Production in at least 2 countries with the validated methods | 7 |

## 4. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Google CASA assessment takes longer or costs more than planned | Medium | High: Gmail detection limited to test users | Start in month 2. Keep manual entry and other sources working without Gmail. |
| Too few pilot participants | Medium | High | Recruit through existing users, Belgian communities and partners. Small incentive. Accept 30 people as the minimum. |
| Off-browser estimation stays imprecise | Medium | Medium | The engine already refuses to judge services it cannot see. Report the limit honestly instead of guessing. |
| A small model is too large or slow for an extension | Medium | Low | The rule-based detector stays as the fallback. |
| Browser store policy changes | Low | High | Keep the extension's permissions minimal and documented. Support Chrome, Edge and Firefox. |
| Privacy incident | Low | High | Data minimisation, AES-GCM token encryption, row-level security, pen test (WP4). |
| Founder capacity (small team) | High | High | Planning is based on the team facts still to be confirmed (see section 5). |

## 5. Facts still needed from the founder

These are needed before the roadmap can go into an application. They are not in the code:

- legal entity, its seat in Flanders and its founding date (VLAIO: younger than 2 years, own
  equity of at least €5,000);
- team members, their roles and time;
- current number of users and paying customers;
- budget: VLAIO requires costs of at least €70,000 or one person-year for the project.
