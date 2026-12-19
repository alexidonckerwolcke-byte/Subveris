# EIC Accelerator: 10-slide pitch deck outline, draft

One message per slide. Use real screenshots of Subveris. Label every synthetic number
"synthetic" on the slide itself.

| # | Title | Message | Content and visual |
|---|---|---|---|
| 1 | Subveris | We tell people which subscriptions they actually use. | Logo, one-line claim, founder name, country (Belgium), `[TO CONFIRM: company name]`. One product screenshot. |
| 2 | The problem | People pay for what they don't use, and don't know the total. | Intrum 2023: 45% of Europeans surprised by their subscription total. Bango 2024: 28% don't know their monthly spend. Digital Fairness Act (Nov 2026) shows the EU sees the problem. |
| 3 | Why today's tools fail | Payments ≠ use. | Table: bank-feed trackers / manual trackers / per-service settings / chatbots vs "knows payments", "knows use", "avoids guessing". |
| 4 | What Subveris does | Measures use, links it to payments, confirms savings. | Three screenshots: usage days per subscription; score with its 5 factors; savings "expected vs confirmed". |
| 5 | Technology | Built, tested, privacy by design. | Data-flow diagram from `architecture.md` (simplified). Key facts: on-device presence model; only daily seconds per service leave the browser; on-device email extraction in EN/NL/FR; 14-day evidence rule; LLM with pseudonymous input and app-computed amounts; 849 automated tests. |
| 6 | Evidence so far | Works on tests; real validation under way. | Synthetic: email detection precision 91.7%, recall 100% (was 51.5%); tracker error 4.4 min per situation; engine 200 subscriptions in about 0.2 s. `[Pilot results when available.]` Label: "synthetic". |
| 7 | The breakthrough (what EIC funds) | Know use on every device, without watching everything. | Chart: "not used" precision vs share of off-browser use (100% → 87.8% → 57.7%). WP2 target ≥90% at 50% off-browser. WP3: on-device model, F1 ≥90% on real receipts in 4 languages. |
| 8 | Business model and traction | Consumers pay because savings are confirmed. | Free / Premium €7.99 / Family €14.99 a month. "Has Subveris paid for itself?" feature. Channels: SEO and AI-search pages, creator affiliate programme. `[TO CONFIRM: users, paying customers, revenue, growth.]` |
| 9 | Plan and milestones | 24 months to TRL 7 in two countries. | Timeline: WP1 pilots (months 1–18), WP2 (3–14), WP3 (5–14), WP4 CASA, DPIA, pen test (2–24). Milestones at months 7, 10, 14, 18, 24. Risks and mitigations in one line each. |
| 10 | Team and ask | `[TO CONFIRM]` | Founder(s) and key hires. Funding requested `[amount]`: grant for WP2/WP3 research, equity `[yes/no]` for scale-up. One closing line: "Europe makes subscriptions easy to cancel. Subveris shows what to cancel." |

## Design notes

- Use the Subveris product colours and the real UI only. Use no stock "AI" imagery or icons of
  brains.
- Each slide should be readable in 10 seconds: one headline, one visual, at most three facts.
- Put the sources in small type at the bottom of slides 2 and 3.
