# VLAIO Innovatieve starterssteun: business and validation plan, draft

> **Read before use.**
> - VLAIO's starter support is a fixed €50,000, paid as 2 × €25,000, for a proof of concept or
>   proof of business.
> - Conditions to check against the current VLAIO page before applying:
>   - a small company with its seat in Flanders, younger than 2 years;
>   - at least €5,000 in own equity;
>   - project costs of at least €70,000 or one person-year;
>   - the company must play a pioneering role.
> - The application goes through a VLAIO-recognised partner, and there is a 15-minute pitch to a
>   jury.
> - VLAIO works in Dutch. Translate this draft before submission, or ask the partner whether
>   English is accepted.
> - `[TO CONFIRM]` marks facts only the founder has.

---

## 1. Company and project in short

- **Company:** `[TO CONFIRM: legal name, legal form, founding date, seat (Flemish municipality),
  enterprise number. VLAIO needs these, but do not put them in the public repository.]`
- **Project title:** "Subveris: proof that usage-based subscription advice saves households
  money".
- **Duration:** 12 months.
- **Goal:** prove with 30–50 real Belgian households that Subveris:
  - detects their subscriptions correctly;
  - measures their use correctly;
  - gives advice they agree with and act on, with savings confirmed in euros.

## 2. The problem and the opportunity

- European consumers lose track of their subscription costs. In a survey of 20,000 consumers in
  20 countries, 45% were surprised by their subscription total (Intrum, 2023).
- Existing tools start from payments, which tell you what you pay but not whether you use it.
- In November 2026 the European Commission proposed the Digital Fairness Act against subscription
  traps. Cancelling becomes easier, but knowing *what* to cancel remains the person's problem.
- Subveris answers that question with measured use, and it does so in Dutch, French and English,
  which suits Belgium as a first market.

## 3. What exists today (technical feasibility shown so far)

Subveris is live at subveris.com with a web app, a browser extension (Chrome, Edge, Firefox) and
an API. Evidence from the code (details in `docs/grant-evidence/`):

| Part | Status | Evidence |
|---|---|---|
| Usage measurement in the browser | Working | Replay of the real tracker: mean error 4.4 min per situation (synthetic) |
| Email detection, EN/NL/FR | Working, synthetic test only | Precision 91.7%, recall 100% on 54 labelled emails (synthetic) |
| Value score, savings engine, confirmed savings | Working | 849 automated tests; 10 savings types; expected vs achieved savings |
| Family plan | Working | Combines members' subscriptions in one currency |
| Data protection | Partly done | Gmail tokens encrypted (AES-GCM); row-level security; data export and deletion. Not yet done: Google CASA assessment, DPIA, external pen test |

**What is not proven:** none of this has been measured with real households. All accuracy numbers
are synthetic. That gap is what this project closes.

## 4. Project plan (12 months)

| Months | Work | Result |
|---|---|---|
| 1–2 | Pilot set-up: consent form, short DPIA, research logging behind an opt-in flag (candidate review log, advice feedback, weekly check-in; see `pilot-protocol.md` section 7), recruitment | Pilot ready; logging tested |
| 2–4 | Google restricted-scope verification and CASA security assessment started for Gmail access | Gmail available to all pilot users, not only test users |
| 3–8 | Pilot 1: 30–50 households, 8 weeks each, Belgium, NL/FR/EN | Real detection precision and recall; usage agreement; advice correctness; confirmed savings |
| 6–10 | Improvements from pilot data: detection rules for real receipts; first version of the method for use outside the browser (weekly check-in plus optional screen-time export) | Measured improvement on pilot data |
| 9–12 | Proof of business: conversion from Free to Premium/Family among pilot users and new users; price test | Conversion rate, willingness to pay, payback per user |
| 12 | Final report | Go/no-go for the EIC Accelerator application at TRL 6 |

### Success criteria (to be confirmed before the pilot starts)

- At least 30 households finish the pilot.
- Email detection precision of at least 85% on real inboxes.
- At least 60% of "not used" advice confirmed as right by participants.
- The median confirmed saving per household is reported, along with the share of households
  whose confirmed saving is larger than the Premium price (€7.99 a month).
- At least `[TO CONFIRM]`% of pilot users convert to a paid plan, or say they would pay.

## 5. Why this is high-risk research and development

1. **Real-world accuracy is unknown.**
   - The synthetic tests were written by the team that built the detector. Real inboxes are
     messier: other languages, PDF invoices, bundles, family plans.
   - Real precision may be much lower, and we cannot know until we measure it.
2. **Use outside the browser.**
   - Our own simulation shows "not used" advice falling from 100% precision to 57.7% when 90% of
     use is on TV or phone apps. Belgian households watch a lot on TV.
   - Whether a light, consent-based signal (a 10-second weekly check-in or a screen-time export)
     can close this gap is an open question.
3. **Access to email.**
   - Reading Gmail for many users needs Google's restricted-scope verification and a CASA
     security assessment. The outcome and the timing are not in our hands.
4. **Behaviour.**
   - Even correct advice may not lead people to cancel. The value of the product depends on
     confirmed savings, which only a pilot can show.

## 6. Why the commercial potential is high

- **Recurring revenue** with prices already live:
  - Premium: €7.99 a month or €79.99 a year;
  - Family: €14.99 a month or €149.99 a year.
- **A built-in value proof.** The product shows each user whether their confirmed savings exceed
  what Subveris costs. That makes the case easy for users and investors to check.
- **Low acquisition cost channels in place:**
  - 54 public guide and price pages, including Dutch pages;
  - pages optimised for search engines and AI assistants;
  - a creator affiliate programme with referral codes.
- **A regulatory tailwind:** the Digital Fairness Act will make cancelling easier across the EU.
- **A path to scale:** after Belgium, the Netherlands and France share the languages Subveris
  already supports. The EIC Accelerator is the next funding step, once the pilot proves TRL 6.
- **Traction today:** `[TO CONFIRM: users, paying customers, revenue. Do not estimate.]`

## 7. Pioneering role

- Subveris measures **use** of subscriptions, not only payments, and keeps "no data" apart from
  "no use."
- It confirms savings after the fact instead of promising them.
- It reads receipts on the device in three languages.
- `[TO CONFIRM: check that no Flemish or Belgian company offers usage-based subscription advice.
  The jury will ask.]`

## 8. Budget (structure; amounts to confirm)

| Cost | Amount |
|---|---|
| Founder time on the project `[TO CONFIRM: months × cost]` | `[€]` |
| Data/ML engineer, part-time, months 6–12 `[TO CONFIRM]` | `[€]` |
| Google CASA security assessment `[get a quote from an authorised lab]` | `[€]` |
| External penetration test `[quote]` | `[€]` |
| DPIA and legal review of the consent form `[quote]` | `[€]` |
| Pilot incentives (for example 45 × one year of Premium, or vouchers) | `[€]` |
| Infrastructure (Supabase, Render, Gemini API) for 12 months `[from invoices]` | `[€]` |
| **Total (at least €70,000 or one person-year)** | `[€]` |
| VLAIO starter support | €50,000 |
| Own funding, other sources | `[€]` |

## 9. Team

`[TO CONFIRM: founder(s), background, time on the project, advisers, planned hire.]`

## 10. Pitch for the jury (15 minutes)

1. The problem in one example: a household paying for six services and using three (1 min).
2. Live demo: extension, usage days, score, a Dutch receipt detected, confirmed savings (5 min).
3. What is proven and what is not, using the synthetic numbers labelled as synthetic (2 min).
4. The pilot plan and its success criteria (3 min).
5. The risks, and why they justify public support (2 min).
6. The business model and the next step after VLAIO, the EIC Accelerator (2 min).

## Sources

- Intrum, European Consumer Payment Report 2023, as reported by [Yahoo Finance](https://finance.yahoo.com/news/intrum-millions-lose-sight-spending-073500072.html?.tsrc=rss)
- European Commission, [Making your online experience fairer](https://commission.europa.eu/news-and-media/news/making-your-online-experience-fairer-2026-11-11_en) (Digital Fairness Act proposal)
- Subveris: `docs/grant-evidence/` (architecture, benchmark, TRL roadmap, pilot protocol)
