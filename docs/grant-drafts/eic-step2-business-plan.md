# EIC Accelerator Step 2: business plan structure and what Subveris can fill in today

Status: draft, 19 December 2026. Step 2 starts only after the Step 1 short proposal is accepted.

**Check the official form first.** The official templates could not be downloaded from this
environment. The structure below comes from public descriptions of the 2026 form (links at the
end), not from the form itself. Before writing, download the current Step 2 form and annexes from
the EU Funding & Tenders portal and adjust the headings to match it exactly.

## 1. What Step 2 asks for (as publicly described for 2026)

- **Application form**: at most 20 pages including the cover (form V2.1, 9 July 2026). An older
  work-programme draft mentions 50 pages; the 20-page limit is the newer one.
- **Business plan content** in three chapters: **Ideation**, **Development**, **Go to market**.
  Go to market covers target market, market size, business model, go-to-market strategy, financial
  projections and financial needs. The form also asks for a SWOT analysis, an action plan and the
  company's Business Readiness Level, and how the business model was validated.
- **Annexes**: implementation plan (at most 10 pages, mandatory for grant-only and blended finance),
  financials and cap table, IP / freedom-to-operate analysis, letters of intent, lump-sum budget,
  pitch deck, and a 3-minute video.
- The evaluation follows the EIC criteria (excellence, impact, level of risk and implementation).
  Use the exact sub-criteria in the official evaluation form.

## 2. Plan structure, mapped to evidence in this repository

Status per part: **Ready** = facts exist in the repository; **Partly** = some facts exist;
**Missing** = only you can supply it.

### Chapter A: Ideation

| Part | What to write | Evidence | Status |
|---|---|---|---|
| Problem | Households lose track of subscriptions and pay for what they no longer use. | Intrum 2023, Bango 2024 (see `eic-short-proposal.md`); `competitors-and-market.md` section 2 | Ready |
| Solution | Measured use on the user's own device, plus advice with an amount and a reason, for a whole household. | `docs/grant-evidence/architecture.md` | Ready |
| Innovation and state of the art | No tool found measures real use; bank tools see payments only. | `innovation-and-ip.md`, `competitors-and-market.md` section 3 | Ready, check competitors again before submitting |
| Team | Who builds and runs it; skills still missing; hiring plan. | none | **Missing** |
| Company | Legal entity, founding date, ownership. | none | **Missing** |

### Chapter B: Development

| Part | What to write | Evidence | Status |
|---|---|---|---|
| Technology Readiness Level | TRL 5 today for the app and engine; TRL 4–5 for usage measurement; the path to TRL 6 and later stages. | `trl-roadmap.md` | Ready |
| Measured results | Detection precision 91.7% / recall 100%; tracker error 4.4 min; engine speed; the off-browser limit. | `benchmark-results.md` | Ready |
| Validation with real users | Pilot design and logging (built, not yet run). | `pilot-protocol.md`; code in `supabase/functions/api/research.ts` | **Partly**: needs real pilot results |
| Work plan | Work packages, milestones, deliverables. | `trl-roadmap.md` (WP1–WP4) | Partly: turn into the 10-page implementation plan |
| Risks | Technical, market, team, regulatory risks with mitigation. | `trl-roadmap.md` risk table | Partly: add team and finance risks |
| Data protection and security | GDPR basis, data minimisation, encryption of Gmail tokens, Google CASA if Gmail access is kept. | `architecture.md` | Partly: DPIA, pen test and CASA not done |

### Chapter C: Go to market

| Part | What to write | Evidence | Status |
|---|---|---|---|
| Target market and size | Bottom-up from Eurostat and Statbel households, with scenarios. | `competitors-and-market.md`, `financial-model.xlsx` (Market sheet) | Ready as method; **scenarios need your conversion data** |
| Business model | Freemium: Free, Premium €7.99/mo or €79.99/yr, Family €14.99/mo or €149.99/yr. Creator affiliate programme. | `client/src/pages/pricing.tsx` | Ready |
| Business model validation | Paying users, conversion, churn, yearly share. | Stripe | **Missing** |
| Go-to-market strategy | SEO and AI-search content (54 pages, 2 Dutch), creator affiliates, extension stores, possible bank partners. | sitemap, marketing admin | Partly: show results with real analytics, not plans |
| Competition | Table and honest weaknesses. | `competitors-and-market.md` | Ready |
| SWOT | See section 3 below. | this file | Draft ready |
| Financial projections | 3-year projection: users, revenue, costs, result, cash. | `financial-model.xlsx` | **Template ready; your numbers missing** |
| Financial needs | Grant amount, equity amount, use of funds, cap table. | none | **Missing** |
| Business Readiness Level and action plan | Where the business stands today and the next steps. | none | **Missing** |

## 3. SWOT (draft, based on facts in this repository)

| Strengths | Weaknesses |
|---|---|
| Measures real use on the device; only daily seconds per service leave the browser. | Browser only: phone and TV apps are not measured (precision of "not used" advice falls to 57.7% when 90% of use is off-browser, in simulation). |
| Advice with an amount and a reason; household view. | No bank data, so less automatic discovery of payments. |
| No bank credentials and no PSD2 licence needed. | No real-user validation published yet; no traction figures yet. |
| Working product with 849 automated tests; benchmark with labelled data. | Small team (to be confirmed); the code repository is public. |

| Opportunities | Threats |
|---|---|
| EU Digital Fairness Act proposal (November 2026) puts subscription traps on the agenda. | Banks and Revolut offer free subscription lists inside apps people already use. |
| Banks pay for subscription tools (Subaio has 15+ bank partners, by its own claim). | Browser or platform policy changes could limit extensions or Gmail access. |
| 32.7% of EU internet users pay for video streaming (Eurostat 2025). | Larger players (Rocket Money, Emma) could enter the EU market or add usage features. |

## 4. Order of work

1. Run the pilot (`pilot-protocol.md`) and collect at least 30 finished participants.
2. Fill in the yellow cells of `financial-model.xlsx` with real Stripe and analytics numbers.
3. Settle the company, team and cap table.
4. Decide on IP: the repository is public; get advice on what to protect and on freedom to operate.
5. Do the DPIA, a penetration test and, if Gmail access stays, Google's CASA assessment.
6. Write the 10-page implementation plan from the work packages in `trl-roadmap.md`.
7. Collect letters of intent (for example from a bank, a consumer organisation or pilot partners).

## Sources for the Step 2 format

- [Access2EIC annotated template, full proposal 2026 (Horizon Europe NCP Portal)](https://horizoneuropencpportal.eu/sites/default/files/2026-03/access2eic_eic-accelerator-annotated-template_full-proposal_2026.pdf)
- [EIC Accelerator business plan questions (European Commission)](https://eic.ec.europa.eu/document/download/a6d5e005-e1be-4c9c-bee7-68c2dcbf1f89_en?filename=Accelerator-Questions.pdf)
- [EIC Accelerator page (European Commission)](https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en)
- [euacc.ai: EIC Accelerator 2026–2027](https://www.euacc.ai/programmes/eic-accelerator) (third party)
- [Rasph: how to apply for Step 2](https://www.rasph.com/how-to-apply-eic-accelerator-step-2-2027) (third party)
