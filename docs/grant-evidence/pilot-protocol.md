# Pilot protocol: measuring Subveris with real people

Status: draft, December 2026. The logging described in section 7 is built and tested; it is not
live in production until the migration is applied and the API function is deployed. No participant
has joined yet.

## 1. Questions the pilot answers

1. **Detection.** How many of the subscriptions Subveris suggests from email are real? How many
   real subscriptions does it miss?
2. **Usage measurement.** How close is the measured browser use to what people report?
3. **Advice.** How often is "not used" or "low use" advice right in the person's own judgement?
4. **Value.** How much do people save in confirmed money, and do any of them regret a cancellation?
5. **Off-browser use.** What share of use happens on TV and phone apps? This is input for WP2.

## 2. Design

- **Type:** prospective observational study, single group, 8 weeks per participant.
- **Where:** Belgium (Flanders and Brussels) first. Languages: Dutch, French, English.
- **Size:**
  - At least 30 people who finish; recruit 45 to allow for drop-out.
  - 30 people with about 6 subscriptions each give about 180 subscriptions. That is enough to
    estimate a precision of about 85% within roughly ±6 percentage points (95% confidence).
- **Who can join:**
  - aged 18 or over;
  - at least 3 paid subscriptions;
  - uses Chrome, Edge or Firefox on a computer at least 3 days a week.
- **Who cannot join:** members of the Subveris team and their households.

## 3. Consent and data protection

- Written informed consent before onboarding, in the participant's language. It explains:
  - what is measured: daily seconds per subscription site, never browsing history;
  - what is read: receipts in Gmail, inside the extension;
  - what leaves the device;
  - how long data is kept;
  - that withdrawal is possible at any time, with deletion of all data (`DELETE /account`).
- Gmail is **optional**. While Google's restricted-scope verification is not complete,
  participants are added as test users of the Google project, and the consent form says so.
- Pseudonymous participant codes in all analysis files. The key that links codes to accounts is
  kept apart from those files, and only the study lead can access it.
- A short DPIA before the start, because of email access and usage measurement.
- Retention: analysis data kept for 24 months after the pilot ends, then deleted. The participant
  can ask for deletion earlier.
- No participant enters a password for another service into Subveris. Connections use the
  provider's own OAuth screen.

## 4. Procedure

| When | What | Time asked of participant |
|---|---|---|
| Week 0 | Consent, install the extension, create an account, optional Gmail connect, entry questionnaire: list of subscriptions with price, plus "how often do you use it and on which devices" | 20 min |
| Week 0 | Participant reviews every Gmail candidate: approve, edit or reject. This gives labelled detection data. | 5–10 min |
| Weeks 1–8 | Normal use. Usage is measured automatically. | 0 |
| Every week | Check-in in the app or by email: "Which of these did you use this week, and on which device?" | 1–2 min |
| Week 2 and week 6 | Optional: share a phone screen-time screenshot for the subscription apps | 2 min |
| Week 4 | Advice is shown. For each item the participant answers: "Is this right?" (yes / no / partly) and "Will you act on it?" | 5 min |
| Week 8 | Exit questionnaire and a 20-minute interview: usefulness, trust, regretted cancellations, willingness to pay | 30 min |

Incentive (proposed): one year of Subveris Premium, or a small voucher, given whether or not the
participant saved money.

## 5. Measures

| Measure | Source | Definition |
|---|---|---|
| Detection precision | Week 0 review | Approved or edited candidates ÷ all candidates |
| Detection recall | Week 0 review and entry list | Subscriptions on the entry list that were suggested ÷ subscriptions on the entry list that have an email receipt in the scan window |
| Field accuracy | Week 0 review | Share of candidates where amount, currency, frequency and renewal date were kept unchanged |
| Usage agreement | Measured `subscription_usage_daily` vs weekly check-in | Per subscription and week: agreement on "used / not used"; difference in active days for browser-first services |
| Off-browser share | Weekly check-in, screen-time screenshots | Share of reported use days that were on TV or phone |
| Advice correctness | Week 4 answers | "Yes" ÷ all answers, by advice type |
| Confirmed savings | `savings_recommendation_actions` and `evaluateResult` | Monthly amount no longer paid, in euros, per participant |
| Regret | Exit questionnaire | Cancellations the participant undid or regretted |

## 6. Analysis plan

- Proportions with 95% Wilson confidence intervals.
- Results are reported by language, by device mix (mostly browser vs mostly apps) and by
  service type.
- Advice correctness is compared between subscriptions with enough tracking (14 days or more)
  and those without.
- Pilot results are compared with the synthetic numbers in `benchmark-results.md`. Differences
  are reported, not hidden.
- The analysis plan is fixed before the data is opened. Any change is listed in the report.
- No success thresholds are claimed until the data is in. The targets in `trl-roadmap.md` are
  targets, not results.

## 7. Pilot logging in the code (built December 2026)

The product already stored most of what is needed:

- daily usage: `subscription_usage_daily`;
- advice actions: `savings_recommendation_actions`, with the values `acted`, `dismissed`, `snoozed`;
- subscription status and price history: `subscriptions`, `subscription_history`.

Added for the pilot (migration `supabase/migrations/20261221_000000_research_pilot.sql`, API module
`supabase/functions/api/research.ts`, page `/pilot`):

1. **Opt-in.** `research_participants` holds a random code (`P-` plus 8 hex characters), the consent
   version and the consent time. Nothing below is stored for users who have not joined. A participant
   can leave at any time and choose to keep or delete their pilot rows.
2. **Candidate review log.** `research_candidate_reviews`: when a detected subscription is approved or
   dismissed (in the extension or on the Detected page), the service name, channel, decision and the
   detected amount, currency, frequency, renewal date and message age are stored. No email text,
   subject or sender address is stored. Limitation: edits made before approval are not logged as
   separate field changes; field accuracy is measured by comparing the detected values with the
   subscription the user saved.
3. **Advice feedback.** `research_advice_feedback`: on each savings recommendation, participants see
   "Is this advice right? yes / partly / no" and "Will you act on it? yes / not sure / no", stored with
   the recommendation key.
4. **Weekly check-in.** `research_weekly_checkins`: per active subscription, used this week or last
   week (yes/no) and on which devices (computer, phone, TV, tablet, other).
5. **Export for analysis.** `GET /admin/research/export`, admin only (the "Research pilot" tab in the
   marketing admin). Rows carry the participant code only: no email addresses, names or user IDs.
   Withdrawn participants are left out. Export files are git-ignored and must not be committed.

The rows are included in the user's own data export and deleted with the account. Tests:
`tests/researchApi.test.ts`, `tests/gmailDetection.test.ts`.

Still to do before the first participant joins: update the privacy notice to describe the pilot
tables, and apply the migration and deploy the API function to production.

## 8. Stopping and safety

- A participant can stop at any time, and their data is deleted on request.
- The pilot is paused if:
  - a security incident affects participant data, or
  - the advice leads to a harmful outcome, such as losing access to something essential.
- All Gmail access is revoked at the end of the pilot for participants who ask for it, and
  always if Google's verification is still pending.
