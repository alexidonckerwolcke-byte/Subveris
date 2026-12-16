# Subveris marketing platform: audit and implementation plan

Status: Phase 1 built (see "Phase 1: what exists now"). Phases 2 to 4 are planned, not built.
Last updated: 2026-12-16.

## 1. Audit of the existing codebase

| Area | What exists | What the marketing platform reuses |
|---|---|---|
| Backend | One Supabase edge function `supabase/functions/api` (Deno). Feature modules such as `affiliate.ts`, `feedback.ts` and `intelligence.ts` take a context object and are unit tested with vitest. | New module `marketing.ts`, built the same way. |
| Admin access | `AFFILIATE_ADMIN_USER_IDS` (a list of Supabase user ids) gates `/affiliate/admin`. `admin-auth.ts` checks an `x-api-key` for cron jobs. | `MARKETING_ADMIN_USER_IDS` (falls back to the affiliate list). Jobs use the existing `x-api-key`. |
| AI | Gemini through `GEMINI_API_KEY` (server only) in `intelligence.ts`, with a rate limit. | Same key behind a provider interface, so OpenAI or Claude can be added later. |
| Email | Resend (`RESEND_API_KEY`) for reminders and digests, a one-click unsubscribe function, notification preferences. | Phase 3 email agent. Same provider, a separate marketing consent list. |
| Scheduled jobs | GitHub Actions cron workflows that call the API with the admin key (renewal reminders, weekly digest, intelligence alerts). No pg_cron. | Phase 2 jobs (token refresh, analytics sync, approved-post publishing) as one more workflow. |
| Analytics | PostHog (consent based) on the client; Search Console set up by the owner. | Phase 2 analytics pulls GA4/GSC through their APIs once connected. |
| Affiliates | Creator codes, clicks, attributions, commissions, an admin page. | Phase 3 influencer agent writes accepted creators into the existing affiliate program. |
| SEO content | Typed guide content (`client/src/content/*.ts`), prerendered and audited on every build. | Content agent drafts go through review and land as the same typed content, never auto-published. |

## 2. What each platform allows (official APIs only)

No password collection, no scraping, no fake accounts, no CAPTCHA bypass, no bulk cold messaging.

| Platform | Posting | Reading own stats | Finding people or sending DMs | What it takes |
|---|---|---|---|---|
| LinkedIn | Own profile and Company Page posts (`w_member_social`, Community Management API for pages) | Page stats with Community Management approval | Not allowed: no people search, no messaging API for normal apps | LinkedIn developer app; page posting needs product approval |
| Facebook Page | Yes (Pages API) | Yes | Replies only to people who wrote first (24-hour window) | Meta app, business verification, app review |
| Instagram (Business) | Yes (Content Publishing API) | Yes | No user search; DM replies only to inbound messages | Same Meta app; Instagram must be a business account linked to a Page |
| X | Yes | Limited | DMs are possible but cold DMs break the rules | Paid API tier |
| Reddit | Technically yes | Yes | Automated promotion breaks subreddit rules and Reddit's terms | Commercial use needs Reddit's approval; plan: manual only |
| TikTok | Content Posting API | Basic | No | App audit by TikTok before public posting |
| YouTube | Uploads and comments | Yes (YouTube Analytics) | No | Google Cloud OAuth app, verification for sensitive scopes |
| Google Search Console | n/a | Yes (Search Analytics API) | n/a | Google OAuth, read-only scope |
| GA4 | n/a | Yes (Data API) | n/a | Google OAuth or service account |
| Bing Webmaster | n/a | Yes (API key) | n/a | Bing API key |
| Gmail | Sending from your own mailbox | n/a | Only to people who opted in | Google OAuth, restricted-scope verification; Resend is simpler |
| Make | Webhooks in and out | n/a | n/a | A webhook URL |

What this means for lead generation: no platform gives an API for finding strangers and contacting them. Leads come from inbound signals (sign-ups, the affiliate form, replies, website contact), from manual entry or CSV import of public business contacts (creators, newsletters, journalists), and from public, permitted searches (the YouTube Data API for channels on a topic). B2B outreach email to a business address is allowed in Belgium under GDPR legitimate interest, one personal message at a time, with an opt-out in every message. Consumer cold email is not.

## 3. Architecture

- **Separate from the user dashboard.** One admin page at `/marketing`, served as the noindex app shell, its data only from `/api/marketing/*`, which returns 403 to anyone not in `MARKETING_ADMIN_USER_IDS`.
- **Every write is audited** in `marketing_audit_log` (who, what, when, before and after).
- **Three execution modes per agent:** `manual` (the agent only suggests), `approval` (the agent drafts, an admin approves, then it runs), `automatic` (it runs; allowed only for action types that have a working, connected executor and a daily cap). The server refuses `automatic` for anything else.
- **Approval queue:** `marketing_actions` with statuses `draft → pending → approved → executed`, or `rejected` / `failed`. An action without a connected executor is marked "publish by hand": the admin copies it, posts it and marks it done. Nothing claims to be posted when it was not.
- **AI provider interface:** `generate(prompt)` with Gemini now, no AI calls when no key is set (the UI says so), a daily call cap, and never personal data in prompts beyond what the admin typed.
- **Tokens:** OAuth tokens (Phase 2) are encrypted with AES-GCM using `MARKETING_TOKEN_KEY`, a server secret, and never sent to the browser. The helper is built and tested in Phase 1.
- **Tables** have row-level security on and no public policies, so only the API (service role) can read or write them.

## 4. Phases

### Phase 1 (built now)
1. Migration: leads/CRM, actions (approval queue), content drafts, integrations, settings, audit log.
2. API module `marketing.ts` with the admin gate, CRM, lead scoring, approval queue, AI content drafts, integration status, settings and audit log.
3. Admin dashboard `/marketing`: Overview, Leads, Approvals, Content, Integrations, Settings, Audit log.
4. Tests for the gate, scoring, modes, queue transitions, encryption and input checks.

### Phase 2: connections and analytics
OAuth connect flows (Google for GSC, GA4 and YouTube; LinkedIn; Meta), encrypted token storage and refresh, a scheduled job that publishes approved posts to connected accounts, and an analytics tab fed by GSC and GA4.

### Phase 3: agents
SEO agent (GSC queries with impressions but low CTR → page suggestions in the queue), influencer agent (YouTube Data API channel search → leads; accepted creators → affiliate program), email agent (B2B outreach one at a time and newsletter to opted-in users, with unsubscribe and suppression list).

### Phase 4: tuning
Weekly report email, per-agent results (posts, clicks, sign-ups by UTM), cost tracking of AI calls, caps adjusted from the data.

## 5. What you must provide

| Needed for | What | Where |
|---|---|---|
| Phase 1 access | Your Supabase user id in `MARKETING_ADMIN_USER_IDS` | Supabase → Edge Functions → Secrets |
| Phase 1 AI drafts | `GEMINI_API_KEY` (already set if the intelligence features work) | Same place |
| Phase 1 database | Run `supabase/migrations/20261216_000000_marketing_platform.sql` | Supabase SQL editor or `supabase db push` |
| Phase 2 tokens | `MARKETING_TOKEN_KEY`: 32 random bytes, base64 (`openssl rand -base64 32`) | Supabase secrets |
| Phase 2 Google | OAuth client id and secret (GSC, GA4, YouTube scopes), redirect URL `https://subveris.com/api/marketing/oauth/google/callback` | Google Cloud console |
| Phase 2 LinkedIn | Developer app client id and secret, Community Management product for page posts | linkedin.com/developers |
| Phase 2 Meta | App id and secret, business verification, app review for pages and Instagram publishing | developers.facebook.com |
| Optional | X paid API keys, TikTok audit, Bing API key, a Make webhook URL | Each platform |

## 6. Phase 1: what exists now
- `supabase/migrations/20261216_000000_marketing_platform.sql`
- `supabase/functions/api/marketing.ts` (routes under `/api/marketing`)
- `client/src/pages/marketing-admin.tsx` at `/marketing`
- `tests/marketingApi.test.ts`

Nothing in Phase 1 posts to a social network or sends email. All seven integrations show "not connected" until Phase 2 builds and you approve each connection.
