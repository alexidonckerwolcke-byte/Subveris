# EIC Accelerator: short proposal (Step 1), draft

> **Read before use.**
> - This is a first draft built from the code and the evidence in `docs/grant-evidence/`.
> - Text in `[TO CONFIRM: …]` needs a fact that only the founder has.
> - Check the section headings against the official Step 1 template of the cut-off you apply to.
>   The structure below follows the usual Step 1 topics.
> - **Timing.** The EIC expects TRL 6 or more. Subveris is at TRL 4–5 today (see `trl-roadmap.md`).
>   Apply after the VLAIO-funded pilot has produced real-user results. Until then, the numbers
>   below are synthetic and are labelled that way.

---

## 1. The problem

People pay for subscriptions they no longer use, and they do not know how much they pay.

- In a survey of 20,000 consumers in 20 European countries, 45% said they were surprised by how
  much their subscription fees had added up (Intrum, European Consumer Payment Report 2023).
- 28% of European consumers say they do not know how much they spend on subscriptions each month
  (Bango, 2024).
- In the United States, 42% of people surveyed had forgotten a subscription they no longer used
  (C+R Research, 2022). We found no recent European survey that measures that gap.
- The European Commission proposed the Digital Fairness Act in November 2026 to tackle
  subscription traps. That proposal makes cancelling easier, but it does not tell a person
  **which** subscriptions to cancel.

### Why current solutions fail

| Approach | What it knows | What it cannot know |
|---|---|---|
| Bank-feed trackers (open banking) | What you pay | Whether you use it |
| Manual trackers and spreadsheets | What you type in | Anything you forget to type, and use over time |
| Built-in settings of each service | One service at a time | The whole household, overlaps between services, value for money |
| Generic AI chatbots | What you tell them | Your real usage. They also guess when data is missing. |

The decision to cancel rests on **use**, and no mainstream tool measures it. Tools that guess
can cause harm: telling someone to cancel a service they use every day on their TV is worse than
saying nothing.

`[TO CONFIRM: name 3–4 competitors and check each claim against their current websites before
submitting.]`

## 2. The innovation

Subveris measures what people **use**, links it to what they **pay**, and gives advice that states
its evidence and is checked afterwards. It is built and running today.

1. **Usage measurement that can tell "no data" from "no use."**
   - A browser extension (Manifest V3; Chrome, Edge, Firefox) measures active time on the sites of
     the person's own subscriptions with a presence model. Every 5 seconds it combines input,
     focus, visibility and audible media.
   - Only the site and the daily seconds leave the device, never the browsing history.
   - The engine waits for 14 days of tracking before it judges use. It never calls a service
     "unused" when that service is mainly used on TVs or phones (24 of the 47 services in the
     catalog).
   - *Synthetic evidence:* in a replay of the real tracker, the mean error is 4.4 minutes per
     situation. When all use is in the browser, "not used" advice has 100% precision.
2. **An explainable value score.**
   - A 0–100 score with five published weights: usage frequency 35, cost per use 25, recent
     activity 20, trend 10, price stability 10.
   - A factor with no data is left out. With no usage evidence there is no score.
3. **Savings that are confirmed, not promised.**
   - 10 types of savings opportunity, each with an expected saving.
   - After the person acts, the system checks whether the subscription was really cancelled or
     its price really dropped, and records the **achieved** saving.
4. **Email detection on the device, in three languages.**
   - Receipts in English, Dutch and French are read inside the extension. Service, amount,
     currency, billing frequency and renewal date are extracted.
   - Nothing is saved until the person approves it.
   - *Synthetic evidence (54 labelled emails):* precision 91.7%, recall 100%. The previous
     version reached 51.5% recall.
5. **A language model used under control.**
   - Gemini writes advice text from pseudonymous facts, and its output must match a schema.
   - The app computes every amount.
   - We train no models of our own, and we do not claim to.

### The breakthrough we will fund

Today's method is exact when use happens in the browser and degrades when it does not. Our
simulation shows "not used" precision falling to 87.8% when half of use is on TV or phone apps,
and to 57.7% at 90%. The EIC project would solve two problems:

- **WP2.** Estimate use outside the browser from signals the person chooses to share:
  viewing-history exports, phone screen-time exports, a 10-second weekly check-in and family
  members. The target is to keep advice precision at 90% or more.
- **WP3.** A small extraction model that runs in the browser for receipts in Dutch, French,
  German and English, with no email content sent to a server. Target: F1 of 90% or more on real
  receipts.

Together these would make Subveris the first tool that can say, with stated confidence, *"you have
not used this in 30 days, on any device,"* without watching everything a person does.
`[TO CONFIRM: "first" must be checked against competitors and patents before it is used.]`

## 3. Market and business model

- **Customers:** households in Europe with several paid subscriptions, starting in Belgium
  (Dutch, French, English). Families are a focus: Subveris has a Family plan that combines
  members' subscriptions.
- **Pricing (live today):**
  - Free plan;
  - Premium at €7.99 a month or €79.99 a year;
  - Family at €14.99 a month or €149.99 a year.
- **Value test built into the product:** "Has Subveris paid for itself?" compares the person's
  *confirmed* savings with the price of their plan.
- **Channels in place:**
  - SEO guides (54 public pages, including 2 Dutch pages);
  - pages optimised for AI search engines;
  - an affiliate programme for creators with referral codes.
- **Traction:** `[TO CONFIRM: registered users, monthly active users, paying customers, monthly
  revenue, growth rate. Leave this out rather than estimate.]`
- **Market size:** `[TO CONFIRM: add a sourced number of European households with 3+ paid
  subscriptions. Do not use an unsourced TAM.]`

## 4. Team

`[TO CONFIRM: founder(s), roles, relevant experience, time commitment, planned hires: for
example one ML/data engineer for WP2/WP3, one security/compliance lead for WP4.]`

## 5. Why EIC funding, and why now

- The research in WP2 and WP3 carries high technical risk: neither method exists in a form we
  can use today. That is why private investors will not fund it at this stage.
- Without it, Subveris remains a good browser tool and nothing more.
- Regulation is moving in the same direction (the Digital Fairness Act). People will be able to
  cancel easily; they still need to know what to cancel.
- **Funding requested:** `[TO CONFIRM: grant amount (up to €2.5M) and whether equity is
  requested.]`
- **Milestones:** see `docs/grant-evidence/trl-roadmap.md` (months 7, 10, 14, 18, 24).

## Sources

- Intrum, European Consumer Payment Report 2023, as reported by [Yahoo Finance](https://finance.yahoo.com/news/intrum-millions-lose-sight-spending-073500072.html?.tsrc=rss)
- Bango 2024 European subscription report, as reported by [StreamTV Insider](https://www.streamtvinsider.com/video/european-subscription-market-remains-lucrative-opportunity-despite-affordability-concerns)
- C+R Research survey, as reported by [CNBC](https://www.cnbc.com/2022/09/06/consumers-underestimate-monthly-subscription-costs-by-at-least-100.html)
- European Commission, [Making your online experience fairer](https://commission.europa.eu/news-and-media/news/making-your-online-experience-fairer-2026-11-11_en) (Digital Fairness Act proposal, November 2026)
- Subveris benchmark: `docs/grant-evidence/benchmark-results.md` (synthetic)

> Open the primary reports (Intrum, Bango) and cite them directly before submission. Secondary
> press coverage is listed here only as a pointer.
