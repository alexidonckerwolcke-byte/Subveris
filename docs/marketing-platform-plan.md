# Subveris marketing platform: audit and implementation plan

Status: Phases 1 to 4, Autopilot (Phase 5), new SEO pages plus GEO, and Facebook Page, X and TikTok posting built (see sections 6 to 9 and 11 to 13). The `api` function deploys itself from main once `SUPABASE_ACCESS_TOKEN` is set (section 10).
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
| Affiliates | Creator codes, clicks, attributions, commissions, an admin page. | Phase 3: creators who answer get an invite to apply to the existing affiliate program, and their application is linked to their lead. |
| SEO content | Typed guide content (`client/src/content/*.ts`), prerendered and audited on every build. | Content agent drafts go through review and land as the same typed content, never auto-published. |

## 2. What each platform allows (official APIs only)

No password collection, no scraping, no fake accounts, no CAPTCHA bypass, no bulk cold messaging.

| Platform | Posting | Reading own stats | Finding people or sending DMs | What it takes |
|---|---|---|---|---|
| LinkedIn | Own profile and Company Page posts (`w_member_social`, Community Management API for pages) | Page stats with Community Management approval | Not allowed: no people search, no messaging API for normal apps | LinkedIn developer app; page posting needs product approval |
| Facebook Page | Yes (Pages API) | Yes | Replies only to people who wrote first (24-hour window) | Meta app; posting to your own Page works in Development mode for people with a role on the app. App review only to let other people connect |
| Instagram (Business) | Yes (Content Publishing API) | Yes | No user search; DM replies only to inbound messages | Same Meta app; Instagram must be a business account linked to a Page |
| X | Yes | Limited | DMs are possible but cold DMs break the rules | API credits (pay per use; posts with a link cost more) |
| Reddit | Technically yes | Yes | Automated promotion breaks subreddit rules and Reddit's terms | Commercial use needs Reddit's approval; plan: manual only |
| TikTok | Content Posting API: uploads to the inbox (the owner taps Post); direct public posting needs TikTok's audit | Basic | No | Developer app with Login Kit and Content Posting API; image domain verified |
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

### Phase 2: connections and analytics (built)
OAuth connect flows for Google (Search Console, GA4, YouTube) and LinkedIn (own profile), encrypted token storage and refresh, publishing approved LinkedIn posts now or at a set time (hourly job), an Analytics tab (Search Console with SEO opportunities, GA4, Bing), and YouTube channel search for creator leads. Facebook Page, X and TikTok were added later (section 13); Instagram still waits for Meta's app review.

### Phase 3: agents (built)
SEO agent (GSC queries with impressions but low CTR → page suggestions in the queue), influencer agent (YouTube Data API channel search → leads; accepted creators → affiliate program), email agent (B2B outreach one at a time and newsletter to opted-in users, with unsubscribe and suppression list).

### Phase 4: tuning (built)
Weekly report email, per-agent results (posts, clicks, sign-ups by UTM), cost tracking of AI calls, caps adjusted from the data.

## 5. What you must provide

| Needed for | What | Where |
|---|---|---|
| Phase 1 access | Your Supabase user id in `MARKETING_ADMIN_USER_IDS` | Supabase → Edge Functions → Secrets |
| Phase 1 AI drafts | `GEMINI_API_KEY` (already set if the intelligence features work) | Same place |
| Phase 1 database | Run `supabase/migrations/20261216_000000_marketing_platform.sql` | Supabase SQL editor or `supabase db push` |
| Phase 2 tokens | `MARKETING_TOKEN_KEY`: 32 random bytes, base64 (`openssl rand -base64 32`) | Supabase secrets |
| Phase 2 Google | OAuth client id and secret (GSC, GA4, YouTube scopes), redirect URL `https://subveris.com/marketing/oauth/callback` | Google Cloud console |
| Phase 2 LinkedIn | Developer app client id and secret, Community Management product for page posts | linkedin.com/developers |
| Phase 2 Meta | App id and secret, business verification, app review for pages and Instagram publishing | developers.facebook.com |
| Optional | X paid API keys, TikTok audit, Bing API key, a Make webhook URL | Each platform |

## 6. Phase 1: what exists now
- `supabase/migrations/20261216_000000_marketing_platform.sql`
- `supabase/functions/api/marketing.ts` (routes under `/api/marketing`)
- `client/src/pages/marketing-admin.tsx` at `/marketing`
- `tests/marketingApi.test.ts`

Nothing in Phase 1 posts to a social network or sends email. All seven integrations show "not connected" until Phase 2 builds and you approve each connection.

## 7. Phase 2: what exists now

- `supabase/migrations/20261216_120000_marketing_phase2.sql`: OAuth state table, account id and metadata on integrations, `publish_at` on actions.
- `supabase/functions/api/marketing-connections.ts`: OAuth (PKCE for Google), token refresh, Search Console, GA4, YouTube, LinkedIn publishing, Bing.
- `supabase/functions/api/marketing-crypto.ts`: AES-GCM token encryption.
- `/marketing/oauth/callback`: the page Google and LinkedIn send you back to. It removes the code from the address bar and hands it to the API with your admin login, so only the admin who clicked Connect can finish it, within 10 minutes, once.
- `.github/workflows/marketing-publish.yml`: hourly, publishes approved posts whose time has come. A post held back by the daily limit waits for the next run.
- Tests: `tests/marketingConnections.test.ts`.

How automatic mode works now: it can be switched on only for the Content and Social agents, and only while LinkedIn is connected. Then an AI LinkedIn draft is approved and published immediately, up to the agent's daily limit. Drafts for other platforms still wait for approval. Disconnecting LinkedIn puts every agent back on Approval.

### Setup for Phase 2

**1. Secrets (Supabase → Edge Functions → Secrets)**

| Secret | Value |
|---|---|
| `MARKETING_TOKEN_KEY` | Output of `openssl rand -base64 32`. Keep it: losing it means reconnecting every account. |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | From step 2 |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | From step 3 |
| `BING_WEBMASTER_API_KEY` (optional) | Bing Webmaster Tools → Settings → API access |
| `MARKETING_GSC_SITE` (optional) | e.g. `sc-domain:subveris.com`. Without it the first subveris.com property is used. |
| `MARKETING_GA4_PROPERTY_ID` (optional) | e.g. `123456789`. Without it the property whose name contains "Subveris" is used. |
| `MARKETING_APP_ORIGIN` (optional) | Defaults to `https://subveris.com` |

**2. Google Cloud console**
1. Create a project, then enable: Google Search Console API, Google Analytics Data API, Google Analytics Admin API, YouTube Data API v3.
2. OAuth consent screen: External. Add the scopes `webmasters.readonly`, `analytics.readonly`, `youtube.readonly`, `openid`, `email`.
3. Credentials → OAuth client ID → Web application. Authorized redirect URI: `https://subveris.com/marketing/oauth/callback`.
4. Important: while the consent screen is in "Testing", Google expires refresh tokens after 7 days, so the connection would need reconnecting weekly. Set the publishing status to "In production". Google may ask for verification for these scopes; until then you see an "unverified app" warning when you connect, which is fine for your own account.

**3. LinkedIn developer portal (linkedin.com/developers)**
1. Create an app (it must be linked to a LinkedIn Company Page; create one for Subveris if needed).
2. Products: add "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn".
3. Auth → Authorized redirect URL: `https://subveris.com/marketing/oauth/callback`.
4. LinkedIn access tokens last 60 days and normal apps get no refresh token: the Integrations tab shows "Expired: reconnect" when it is time.

**4. GitHub Actions** uses the existing `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `ADMIN_API_KEY` secrets of the production environment. Nothing new.

## 8. Phase 3: what exists now

- `supabase/migrations/20261216_180000_marketing_phase3.sql`:
  - New tables: suppression list, one row per marketing email sent, and agent runs.
  - Agent options column, and SEO suggestion details with a dedupe key.
  - On leads: the YouTube channel id and a link to an affiliate application.
  - `product_news` opt-in (off by default) and its consent time on `notification_preferences`.
- `supabase/functions/api/marketing-agents.ts`: the SEO and creator agent rules.
- `supabase/functions/api/marketing-email.ts`: unsubscribe tokens, Resend sending, webhook signature checks.
- `/marketing` gained these tabs and buttons:
  - **Agents** tab.
  - **Email** tab.
  - In Approvals: "Send email" for outreach; "Send a test to me" and "Send to subscribers" for a Newsletter draft.
  - In Leads: the creator program block (invite, link to an affiliate application).
- `/email/unsubscribe`: the page the unsubscribe link in every marketing email opens. No login; a signed token says which address.
- Settings (user side): a "Product news and tips" switch. It is off for everyone until they turn it on, and the time they turned it on is stored.
- `.github/workflows/marketing-agents.yml`: runs both agents every Monday at 06:23 UTC.
- Tests: `tests/marketingAgents.test.ts`, `tests/productNewsPreference.test.tsx`.

### What each agent does

**SEO agent.**
- Reads 28 days of Search Console data as query and page pairs, using the same rules as the Analytics tab:
  - position 3 to 20 with at least 30 impressions, or
  - top 3 with under 2% of people clicking.
- Adds one task per page to Approvals, with:
  - the numbers;
  - the page's current title and description, read from our own page only;
  - with Gemini on, a suggested new title, description and two additions.
- The same query and page is not suggested again for 90 days.
- The daily limit is new suggestions per day. You change the page in the code, deploy, and mark the task done.

**Creator agent.**
- Searches YouTube for your topics (at most 5) and an optional country.
- Keeps channels inside the subscriber range (default 1,000 to 250,000).
- Skips hidden subscriber counts and channels that are already a lead.
- Adds the best-scored ones as leads.
- It never contacts anyone: the API gives no email. Each search costs about 100 of YouTube's 10,000 free daily units.

**Creator program.**
- Once a creator answers (Replied, Negotiating or Won), "Invite to the creator program" queues a fixed, editable message with the `/affiliate` link. It invents no numbers.
- When they apply, link the lead to their application; the lead then shows the application's status.
- Approving the application stays in `/affiliate/admin`.

**Email agent.**
- **Outreach:** an approved message to a lead with an email goes out from Resend.
  - It has your reply-to address, an unsubscribe link, one-click unsubscribe headers and your business address.
  - It is refused for:
    - suppressed addresses and "Do not contact" leads;
    - a third email to someone who never answered, or a follow-up within 4 days;
    - anything past the daily limit.
  - After sending, the lead becomes Contacted with a follow-up in 7 days.
- **Newsletter:** a Newsletter draft, approved, goes only to users who turned on product news, minus the suppression list. Each person gets their own unsubscribe link.
  - "Send a test to me" goes to your own login email.
  - At most one newsletter every 7 days, which is the promise in Settings.
  - Up to 1,000 people per click (press again for the rest); failed sends can be retried and nobody gets it twice.
- **Unsubscribe:** the person's address goes on the suppression list. Their lead becomes "Do not contact" and product news is turned off.
  - Turning product news back on in Settings lifts an earlier unsubscribe.
  - Bounces and spam complaints are never lifted.
- **Bounces and complaints** come in through a signed Resend webhook and are added to the suppression list automatically. Temporary bounces are ignored.

### Setup for Phase 3

1. Run `supabase/migrations/20261216_180000_marketing_phase3.sql` in the Supabase SQL editor (after the Phase 1 and 2 migrations).
2. Add these Supabase secrets:

| Secret | Value |
|---|---|
| `MARKETING_SENDER_ADDRESS` | The business address shown in every marketing email footer, e.g. your registered company address. Required by law for marketing email. |
| `MARKETING_REPLY_TO` | Your own inbox, where replies to outreach go. Needed for outreach, not for the newsletter. |
| `MARKETING_EMAIL_FROM` (optional) | e.g. `Alexi from Subveris <hello@subveris.com>`. Defaults to `EMAIL_FROM`. The domain must be verified in Resend. |
| `RESEND_WEBHOOK_SECRET` | From step 3. |
| `RESEND_API_KEY`, `UNSUBSCRIBE_TOKEN_SECRET` | Already set if renewal reminders work. |

3. In Resend → Webhooks:
   - Add the endpoint `https://<project>.supabase.co/functions/v1/api/marketing/webhooks/resend`. The Email tab shows the exact address.
   - Choose the events `email.bounced` and `email.complained`.
   - Copy the signing secret (`whsec_...`) into `RESEND_WEBHOOK_SECRET`.
4. Redeploy the `api` edge function and Render.
5. In `/marketing` → Agents, add your creator search topics. Both agents need Google connected (Phase 2).

Not built, on purpose: sending to bought or scraped lists, automatic follow-ups, and email to people who did not opt in or are not a public business contact.

## 9. Phase 4: what exists now

- `supabase/migrations/20261216_220000_marketing_phase4.sql`:
  - `marketing_ai_calls`: one row per AI draft (purpose, agent, tokens, ok or failed).
  - `marketing_config`: the weekly report switch and your AI prices.
  - `marketing_reports`: one row per weekly report; the unique week stops a second send.
  - `marketing_campaign_visits`: visits per campaign per day. No cookie, visitor id or IP address.
  - `marketing_signup_attributions`: which campaign a new account came from. Deleted with the account.
- `supabase/functions/api/marketing-reports.ts`: campaign tags, token counting and cost, results per agent, limit advice, the report text.
- `client/src/components/campaign-capture.tsx`: counts campaign visits and, with Marketing consent, credits a sign-up.
- `/marketing` → **Results** tab, and "Copy text with tracked links" in Approvals.
- `.github/workflows/marketing-agents.yml`: after the agents, sends the weekly report (also when an agent failed).
- Privacy policy and cookie policy: a paragraph on campaign links and the `subveris.campaign` value.
- Tests: `tests/marketingResults.test.ts`.

### How the numbers are made

**Campaign links.**
- Every link to subveris.com in a published LinkedIn post, an outreach email or a newsletter gets `utm_source`, `utm_medium` and `utm_campaign=mkt-<agent>-<first 8 characters of the item id>`.
- Posts you share by hand: use "Copy text with tracked links".
- Other links, email addresses and links that already have a `utm_campaign` stay as they are. SEO tasks and blog outlines are not tagged.

**Visits.** Opening a campaign link adds one to that campaign's count for the day. This works for everyone, with or without cookies, because nothing is stored in the browser and the server keeps no visitor id or IP address. Only campaigns of items that exist are counted, and only from the Subveris site.

**Sign-ups.**
- Only when the visitor allowed Marketing in the cookie banner, the campaign is kept in the browser for 30 days.
- If they create an account in that time, the account is credited to the campaign once and the value is removed. An account made before the visit is never credited.
- So the sign-up number is a lower bound: visitors who declined cookies are not in it.

**Per agent.** For the last 7 or 30 days: new items, approved, rejected, approval rate, published by Subveris, done by hand, emails sent, leads added, visits and sign-ups.

**AI cost.**
- Gemini's token counts are stored for each draft. When the provider gives none, tokens are estimated as text length / 4 and marked as estimated.
- The cost appears only after you enter your price per million input and output tokens in Results. Copy them from your Google AI billing page; Subveris does not guess prices.

**Daily limit suggestions.**
- Lower: at least 10 decisions in 30 days and under 30% approved. The limit is halved.
- Raise: at least 5 decisions, 70% or more approved, and the limit was reached on 4 of the last 7 days (SEO agent: 2 weekly runs stopped at the limit). The limit goes up by half.
- Only decisions made since the limit was last changed count, so applying a suggestion does not bring the same one back.
- Nothing changes until you press Apply.

**Weekly report.**
- Every Monday after the agents, each admin gets the last 7 days by email: the totals and results per agent, the best campaigns, items to approve, follow-ups due, AI calls and cost, subscribers, new suppressions and limit suggestions.
- Sent at most once per week. A failed week is tried again on the next run.
- Turn it off, or send this week's report to yourself now, in Results.

### Setup for Phase 4

1. Run `supabase/migrations/20261216_220000_marketing_phase4.sql` in the Supabase SQL editor, after the Phase 1 to 3 migrations.
2. Redeploy the `api` edge function and Render.
3. No new secrets: the report uses `RESEND_API_KEY` and goes to the login email of each id in `MARKETING_ADMIN_USER_IDS`.
4. In `/marketing` → Results, enter your Gemini prices to see the cost.

Not built, on purpose: Google Analytics campaign reports (the site uses PostHog, not GA4) and any tracking of people who declined cookies.

## 10. Deploying the api function

`.github/workflows/deploy-supabase-api.yml` deploys `supabase/functions/api` to Supabase after the quality checks pass on main, or when you start it by hand (GitHub → Actions → "Deploy Supabase api function" → Run workflow). It then checks that `/marketing/overview` answers 401 (the new version is live) and fails if it still answers 404.

Setup, once:
1. Supabase dashboard → Account → Access Tokens → generate a token.
2. GitHub → the repository → Settings → Environments → production → add the secret `SUPABASE_ACCESS_TOKEN` with that token.

The workflow does not run database migrations. Run new files from `supabase/migrations` in the Supabase SQL editor; the marketing page names any that are missing.

## 11. Phase 5: Autopilot

A daily manager plans the marketing work and hands each task to the agent that owns it. Code: `supabase/functions/api/marketing-autopilot.ts` (the decisions, pure functions) and the Autopilot part of `marketing.ts` (state, running the tasks, the run log). Admin page: `/marketing` → **Autopilot**.

**When it runs.** `.github/workflows/marketing-autopilot.yml`, every day at 07:41 UTC, calls `POST /marketing/jobs/autopilot` with the admin key. One scheduled run per day (unique index); a failed or stuck run is retried the same day. **Run now** on the page runs it at any time. It starts **off**: press "Turn on Autopilot".

**What the manager plans, in this order** (each step checks the real state first):
1. Finish a newsletter Autopilot started and could not send in one go.
2. A LinkedIn post on posting days (0 to 7 a week; 3 = Mon, Wed, Fri). The topic is a search term from recent SEO suggestions, else the next unused topic from your list or the built-in one. Published right away only while LinkedIn is connected and the Social agent is on Automatic ("Publish LinkedIn posts without asking me"); otherwise it waits in Approvals. No new post while 7 earlier ones still wait (a week of daily posts).
3. A newsletter every 14 to 90 days (default 28), only to users who turned on product news. The **first** newsletter always waits for you; later ones go out by themselves if "Send newsletters without asking me" is on.
4. Follow-ups to contacted leads whose follow-up date passed (max 3 a run, one follow-up per lead, never past 2 unanswered emails) and first messages to new leads scoring 50 or more (max 2 a run). **Always drafts for your approval**: Autopilot never emails a lead.
5. The SEO scan and the creator search when the Monday job did not run for 8 days.
6. Daily limits from the Results advice, between 1 and 20 ("Adjust daily limits from the results").

Each run has an AI budget (1 to 30 drafts, default 8) and a time budget; what does not fit is planned again next run. Agents on Manual are skipped. Existing pages are never changed; new guide pages are section 12.

**Stop everything** blocks every publish and send, by Autopilot, by the hourly job and by hand, until you press Resume.

**Daily email** to each admin: what was done, what waits for you, and what to connect so Autopilot can do more. Sent only when something happened or waits. Needs `RESEND_API_KEY`.

**Public log.** The repository is public, so the job prints only task types and outcomes; notes (which can name leads) stay in the run log on the page.

Setup:
1. Run `supabase/marketing-migrations-all.sql` (or `20261217_000000_marketing_autopilot.sql`) in the Supabase SQL editor.
2. Deploy the `api` function and Render.
3. `/marketing` → Autopilot → Turn on Autopilot. To unlock more: connect LinkedIn and Google (Integrations), set `RESEND_API_KEY` and `GEMINI_API_KEY`.

## 12. New SEO pages and GEO

**New guide pages (fully automatic, off until you turn it on).** Marketing > Autopilot > "Write and publish new guide pages", 1 or 2 a week (never more), at least 3 days apart, one try a day.

How a page is made and published:
1. `.github/workflows/marketing-seo-pages.yml` runs every day at 06:17 UTC and calls `POST /marketing/jobs/seo-pages/next` with every path on the site.
2. The API picks a service with no guide yet: your list first, then services people search for ("cancel X" queries from the SEO agent), then a built-in list. Paths that exist, are live, were taken down, or failed in the last 14 days are skipped.
3. Gemini with Google Search grounding writes the guide as JSON in the CancelGuide shape (`marketing-seo-pages.ts`).
4. Strict checks: every field and length, no prices, no links or markup in the text, 3 to 6 FAQs with different answers, unique headings, at least 250 words. Sources: the service's own website must be among the domains Google Search returned, at least one source must be on it, and every source must be a page Google returned or one that loads now. A page that fails is stored with its reasons (shown on the Autopilot tab) and nothing is published.
5. The workflow re-checks the guide (`scripts/generated-guides.ts`), writes `client/src/content/generated-guides/<path>.json`, rebuilds the index and sitemap, then runs the type check, unit tests, production build (prerender, FAQ checks) and SEO audit. Only when all pass does it commit to main (Render deploys it) and report `published`; otherwise it reports `failed`.
6. **Take down**: the button on the Autopilot tab marks the page; the next workflow run deletes the JSON file, commits and reports `removed`. Hand-written pages are never touched. A taken-down page is not written again automatically.

Generated pages get a route, the prerendered HTML with HowTo, FAQPage, Article and breadcrumb data, a place in the sitemap, the guides hub ("More services") and related-guide lists.

Limits to know: the AI can still misread a help page. The checks prove the sources exist and come from the service's own site; they cannot prove every step is right. The page shows the sources and the check date. Look at new pages now and then and use Take down when one is wrong. A push to main can be refused if branch protection is added later; the run then reports failed.

**GEO (AI search).**
- `llms.txt` is written at build time with every public page, its title and description (`https://subveris.com/llms.txt`).
- Guides already carry the structured data AI answers read.
- **AI visibility check** (Autopilot, weekly, off until turned on): Gemini with Google Search answers up to 5 questions (yours or the defaults); each answer is stored with whether subveris.com was a source, whether Subveris was named, and the other domains cited. This measures Google's AI only; ChatGPT, Perplexity and others have no API for this and are not measured.

Secrets: `GEMINI_API_KEY` (already used). Optional `GEMINI_SEARCH_MODEL` when the default model does not support Google Search. Google Search grounding is billed by Google per search on paid tiers; check ai.google.dev/gemini-api/docs/pricing. When the main model is overloaded (503) or its free quota is used up (429), every Gemini text call (marketing, SEO guides with Google Search, viral formats, the AI recommendations in the app) is asked once more on `GEMINI_FALLBACK_MODEL` (default `gemini-flash-latest`, its own free quota); set it to `off` to turn this off.

**Groq (free plan).** With the Supabase secret `GROQ_API_KEY` set, Groq writes every text (posts, editor reviews, creator emails and replies, plans, the daily check, the newsletter, viral formats, the AI advice in the app) and speaks English reel voice-overs (`GROQ_TTS_MODEL`, default `canopylabs/orpheus-v1-english`, whose terms are accepted once in the Groq console Playground; voice `GROQ_TTS_VOICE`, default `autumn`; 200 characters per request, so a line is spoken in pieces and joined). Models: `GROQ_MODEL` (default `openai/gpt-oss-120b`), then `GROQ_FALLBACK_MODEL` (default `openai/gpt-oss-20b`, its own limits) when the first one's limit is reached. Free-plan limits per model: 10 requests a minute, 100 a day, 8,000 tokens a minute, 200,000 a day; a per-minute limit is waited out ("try again in 7.5s"), a daily one stops until the next day. Searches (SEO guides, research desk, AI visibility, the Instagram creator search) use Tavily with the Supabase secret `TAVILY_API_KEY` (free plan, one credit per basic search): Groq writes up to 3 search queries, Tavily returns 4 results per query, and Groq answers from at most 10 results of 600 characters each, a few thousand tokens in all. The Instagram creator search needs no AI at all: one Tavily search per topic limited to instagram.com (15 results), whose links and titles name the accounts ("instagram.com/name/reel/…", "(@name)"); each account is then checked through Business Discovery as before. Candidates come from three places: the accounts in "Instagram accounts to learn from" themselves; the creators those accounts, and creators already found, mention with @ in their latest 50 posts (three such accounts a day, in turn), so the search follows who works with whom; and the web searches, the founder's topics plus three broader phrasings a day. Each run looks up 40 accounts at most; the rest wait in a queue (200 at most, a week). An account that did not fit (follower range, personal account, inactive, off topic, language, likes, AI check) is not looked up again for 60 days, so the lookups go to new accounts; creators already on the list are not looked up at all. Without a Tavily key they use Gemini with Google Search. Groq's own browser search is not used: it read whole pages into one request (over a million tokens for one creator search, and too long for the model on research), far past the free plan. With Tavily, the AI visibility check measures whether subveris.com is among the web results and named in the answer, not Google's AI. Gemini is also the backup voice and the only one for Dutch and French voice-overs and for watching YouTube videos. `AI_TEXT_PROVIDER=gemini` keeps Gemini for everything even with a Groq key.

Setup:
1. Run `supabase/marketing-migrations-all.sql` (or `20261218_000000_marketing_seo_pages.sql`).
2. Deploy the `api` function.
3. The workflow uses the same GitHub secrets as the other marketing jobs (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `ADMIN_API_KEY` in the production environment) and the built-in `GITHUB_TOKEN` to push.
4. Marketing > Autopilot: turn on "Write and publish new guide pages" and "Check every week whether Google's AI cites Subveris".

## 13. Facebook Page, X and TikTok

Autopilot now posts on up to four channels on each posting day: LinkedIn, Facebook Page, X and TikTok (Marketing > Autopilot > "Where Autopilot posts"). One topic per day, a separate text per channel. Old settings keep LinkedIn only until you tick more.

| Channel | What Subveris does | What stays with you |
|---|---|---|
| Facebook Page | Publishes approved (or, on Automatic, every) post to your Page through the Graph API (`POST /{page-id}/feed`, v26.0 by default). | Pick the Page under Integrations when you manage several. |
| X | Publishes from your account (`POST /2/tweets`). Posts are written without links: X charges more for posts with a URL, and the text must fit 280 characters (links count as 23). | Each post uses your X API credits. With no credits X refuses and the item shows the reason. |
| TikTok | Sends a photo post (4 brand slides from `subveris.com/marketing/tiktok/` plus the caption) to your TikTok inbox (`MEDIA_UPLOAD`). | TikTok leaves the last step to you: open TikTok, add a sound, tap Post. Direct public posting needs TikTok's audit and its rules want you to choose visibility each time, so Subveris does not do it. |

Without a connection a channel still gets its post, to copy and post yourself (TikTok: the caption and the slide links). The Social agent's mode applies to all channels: Automatic publishes at once, Approval waits in Approvals. Each channel stops getting new posts while 3 of its earlier ones wait.

Tokens are encrypted with `MARKETING_TOKEN_KEY` like the others. Facebook stores a Page token (does not expire) and the long-lived user token (to switch Pages and to remove the app on Disconnect). X and TikTok refresh their tokens themselves; X rotates its refresh token on every refresh.

Setup (redirect URL for all three: `https://subveris.com/marketing/oauth/callback`):
1. Run `supabase/marketing-migrations-all.sql` again (or only `20261219_000000_marketing_social.sql`): it lets the new platforms through the sign-in table.
2. **Facebook**: at developers.facebook.com create an app with Facebook Login, add the redirect URL, and request `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` and `business_management`. A Page owned by a business portfolio is often missing from Facebook's own Page list; with `business_management` the connection also reads the portfolio's own and client Pages (Instagram works the same way). You need a role on the app (admin, developer or tester) and on the Page. Secrets: `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`. Optional: `FACEBOOK_LOGIN_CONFIG_ID` (for a Business app that uses Facebook Login for Business), `FACEBOOK_PAGE_ID` (which Page to use first), `FACEBOOK_GRAPH_VERSION` (default `v26.0`). If no Page shows up, sign in again and tick the Page in Facebook's dialog.
3. **X**: at developer.x.com create an app, turn on OAuth 2.0 with type "Web App" (confidential client), read and write, add the redirect URL, and add credits to the developer account. Secrets: `X_CLIENT_ID`, `X_CLIENT_SECRET`.
4. **TikTok**: at developers.tiktok.com create an app with Login Kit and the Content Posting API, add the redirect URL, and verify the domain `subveris.com` (or the URL prefix `https://subveris.com/marketing/tiktok/`) for pulling images. Secrets: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`. Until TikTok audits the app, inbox uploads work for the account owner; the audit is only needed for direct public posting.
5. Deploy the `api` function, connect each account under Integrations, then tick the channels under Autopilot.

The slides are made from real app screenshots by `node scripts/render-tiktok-slides.mjs` (English, Dutch and French; Autopilot uses the language set on the Autopilot tab). Run it again after changing the texts or screenshots.

Limits: Instagram gets reels only (section 15). Facebook groups and personal profiles cannot be posted to through the API. Nothing reads likes or comments back yet; clicks from posts show up under Results through the campaign tags.

## 14. Phone assistant

Marketing > Phone. Subveris calls you when something fails or needs your decision (a creator asks for money, a contract), and you can call it. It is a voice AI that listens: you can ask what is waiting, approve or reject items, answer a decision, change a standing instruction, stop or resume everything. Every call starts with your PIN. A missed call becomes one SMS when SMS fallback is on.

- Calls go through Twilio. The speech runs through Twilio ConversationRelay to the website server (`/voice/relay` in `server.js`), which passes each sentence to the `api` function. The relay never logs what is said; the transcript is stored in `marketing_voice_calls` and shown on the Phone tab.
- Quiet hours, a daily call limit and merging (several alerts become one call) keep it from calling too much.

Setup:
1. Run `supabase/marketing-migrations-all.sql` (or `20261220_000000_marketing_assistant.sql`).
2. At twilio.com buy a phone number with Voice. Add the Supabase secrets `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_PHONE_NUMBER` (the number in +32... form). `MARKETING_TOKEN_KEY` is already set.
3. In Twilio, set the number's "A call comes in" webhook to the incoming URL shown on the Phone tab (`.../functions/v1/api/marketing/voice/incoming`, HTTP POST).
4. In the Twilio console, accept the AI/ML features addendum (ConversationRelay needs it).
5. Deploy the `api` function, then fill in your phone number and PIN on the Phone tab and press "Call me now (test)".

Optional: `MARKETING_VOICE_RELAY_URL` when the website is not at `https://subveris.com`.

## 15. Reels

Autopilot (or "Make a reel now" on the Autopilot tab) has the AI write a 20 to 40 second script. Gemini speaks the voice-over, and the "Marketing reels" GitHub workflow (08:23 and 14:23 UTC) renders a vertical 1080x1920 video. The video is made from real Subveris screens with subtitles, using Playwright and ffmpeg, and stored in the public `marketing-media` bucket. Then one item per channel goes to Approvals, or straight out when the Social agent is on Automatic and the channel is connected.

| Channel | What happens |
|---|---|
| TikTok | The video goes to your TikTok inbox; you paste the caption and tap Post. |
| Instagram Reels | Published to your professional account (needs the Instagram connection). Processing can take a few minutes; the hourly job finishes it. |
| Facebook Reels | Published to your Page (at most 30 a day). |
| YouTube Shorts | Uploaded to your channel. Google keeps uploads from an unaudited API project private until you make them public in YouTube Studio, or until Google audits the project. |

X gets no reels. Setup: run the migration (it creates the bucket), deploy the `api` function, then connect Google again (it now asks for YouTube uploads) and Facebook again. Connect Instagram under Integrations: it uses the same Meta app, with `instagram_basic`, `instagram_content_publish` and `instagram_manage_insights`, and your Instagram must be a business or creator account linked to the Page. Optional secrets: `FACEBOOK_INSTAGRAM_CONFIG_ID` (Facebook Login for Business), `GEMINI_TTS_MODEL` and `GEMINI_TTS_VOICE` (default voice Kore). The workflow uses the secrets the other workflows already use.

### Viral formats for reels

Each week (step `viral_formats`, 1 AI call), the Reels agent studies reels that went viral on subscription and money topics. Each new reel is a close, faceless remake of one of them, in its own words.

- **Where it looks** (setting `viralSource`, Autopilot > Reels): `instagram` (default), `youtube` or `both`.
  - Instagram accounts to learn from (Autopilot > Reels, up to 20: `@name`, a profile link or a reel link): each week it reads the latest 50 posts of up to 8 of them through Business Discovery (the connected account, `instagram_manage_insights`; only business and creator accounts) and studies their most-liked reels with 5,000+ likes. A reel link is studied whatever its likes; the account behind it is found once through Meta's oEmbed (`instagram_oembed` with the app token, the "oEmbed Read" feature), or else a web search for the link (Tavily) names a likely account, used only when that reel is among the account's latest posts in Business Discovery; otherwise the page asks for the @username. A linked reel is also looked for among the posts of every account in the list, and for a known account up to 300 posts back (5 more pages of 50; from those only the linked reel is kept). These accounts come before hashtags (whose top posts are mostly photos: 1 reel in 199 posts on the first live search), and the creator search gets them as examples of the creators to find.
  - Instagram: Meta's official hashtag search (`ig_hashtag_search`, then `/{hashtag}/top_media`) on up to four rotating hashtags a week, stopping once enough viral reels are found (#subscriptions, #moneytips, #budgeting…). It keeps video posts with 5,000+ likes it has not studied, best first. Instagram gives apps the caption, likes and comments, never the video or view counts, so the AI works from the caption and likes. This needs Meta's approval of the "Instagram Public Content Access" feature; until then the step says so and the reels learn from the founder's examples. Instagram allows 30 different hashtags per 7 days; this uses 2.
  - YouTube: the official YouTube Data API (`search.list`, `videoDuration=short`, `order=viewCount`, last 180 days); shorts of 75 seconds or less with 50,000+ views. Gemini watches these (the link goes with the prompt). If it cannot, the same call works from titles.
- **Founder examples:** one per line, the link first, then what happens in it. YouTube links are watched; for Instagram and TikTok links the AI only uses the note (no official API to open other people's videos, and scraping is not allowed). A link without a note is skipped with a message.
- **What is saved per format** (`marketing_config` key `reels`, at most 10): hook, beats, the original line by line (what each line does, never its words), its length, the narrator's tone, a matching Gemini voice from `REEL_VOICES`, on-screen text, pacing, why it works and a Subveris idea.
- **The remake:** each reel (Autopilot or "Make a reel now") takes the next format: never used first (most views, or likes × 20, first), then the one used longest ago. The script mirrors the original line by line in the same order and about the same length, every line doing the same job with Subveris facts. The script stores the matching voice and the voice-over is spoken in it. It never copies the original's words, jokes, names, music, voice or footage, and never mentions it. The Approvals note names the format and the voice.
- **Faceless:** the renderer makes Subveris screens, big captions and an AI voice; no person on screen and no trending audio.
- Routes: `GET /marketing/reels/formats`, `POST /marketing/reels/formats/run`, `POST /marketing/reels/formats/remove`.

## 16. Creators: finding them and talking to them

What is possible through official channels only:
- **YouTube**: the weekly creator scan (Agents) finds channels that made videos on the topic recently. When a channel description lists a business email, it is stored on the lead.
- **Instagram**: Instagram has no search by topic for apps. The weekly creator search therefore asks Gemini with Google Search for public Instagram creator profiles on each search topic (up to 6 per topic, 15 per run), then checks every username through Instagram's Business Discovery API: followers, bio, website and the business email in the bio. Only business and creator accounts in the follower range become leads. instagram.com itself is never fetched and nobody gets a DM. Usernames the AI gets wrong simply fail the lookup. Needs Instagram connected (with instagram_manage_insights) and `GEMINI_API_KEY`; Meta may require app review before Business Discovery works for accounts other than your own.
- On the Leads tab, "Instagram creators" still looks up usernames you found yourself (up to 10 at a time).
- **Where to search:** Agents tab > Creator agent > "Where to search": Instagram only, YouTube only, or both (default). With Instagram only, YouTube is never searched; saved YouTube leads are still cleaned up when Google is connected.
- **Instagram popularity:** Instagram's API gives no views for other people's posts, so the Instagram search uses the follower range and the median likes of the 6 newest posts (default at least 100; creators who hide likes are not held back by this). Instagram leads also get the AI check.
- **Instagram and the AI budget:** each Instagram topic is one AI call with Google Search. Autopilot searches 2 topics per run, a different 2 each day; "Run now" searches all topics.
- **Only creators who fit** (YouTube and the automatic Instagram search):
  - **Active:** the search looks at videos from the last 60 days, not at channel names. A channel with no video in 60 days, or with fewer than 10 videos or posts, is left out. On Instagram the 6 newest posts are read.
  - **On topic:** their own description or bio and recent titles or captions must be about subscriptions, saving money, budgeting, apps or AI tools. Weak words ("tech", "tips", "cancel", "Gemini") only count together with a strong one, and a creator who mostly posts about something else (gaming, music, makeup, betting…) is left out.
  - **AI check:** one AI call per scan reads the shortlist and drops creators whose audience would not care about Subveris. If the AI is off or does not answer, the rules above decide alone.
  - **Popular:** the median views of their recent videos must reach the minimum (default 5,000), on top of the subscriber range (default 10,000 to 1,000,000). Views count in the lead score too.
  - **Language:** default English. YouTube is asked for videos in that language, and a creator whose videos YouTube tags as another language, or whose titles are clearly in another language or script, is left out. When it cannot tell, the AI check decides. Settable on the Agents tab (English, Dutch, French, German or any).
  - **Business email:** taken from the channel description or from the descriptions under their recent videos ("Business inquiries: …"), through the YouTube API. Creators with an email come first.
  - Each lead says why it fits, its views and its recent videos.
  - Without search topics of its own, the scan uses topics that fit Subveris (subscriptions, AI tools, AI apps, budgeting apps, abonnementen besparen).
- **When it searches:** Autopilot runs the creator search once a week, and every day while fewer than 5 new creators with a business email wait for a first email (never twice a day). "Run now" on the Agents tab searches at once. Each search adds at most the Creator agent's daily limit of new leads (default 5; change it on the Agents tab), and spends about 500 of the 10,000 daily YouTube quota units.
- **First emails right away:** right after a search, the best new creators with a business email (up to 10; five personal emails are written in one AI call) get a first email written in the creator's language. It waits in Approvals (or, with "Email creators without asking me", is sent). Creators without a published email stay in Leads: add their email to the lead and the next run writes the email.
- **Saved creators are checked again:** creators found before these rules, and not contacted yet, are looked at again at the start of the next scan, or under Leads > Find YouTube creators > "Check saved creators again". A creator who stopped posting, gets too few views, posts in another language or about something else is set to lost, with the reason in the notes. Nothing is deleted.
- **TikTok**: there is no creator search or messaging API. Add TikTok creators by hand (Add a lead) with their business email.
- **DMs**: Instagram, TikTok and X do not allow cold DMs from apps. Creators are contacted by email only.

Conversations:
- With "Email creators without asking me" on (Autopilot), Autopilot sends first emails and one follow-up by itself. It does this only for creators who publish a business email, within the Email agent's daily limit, and never to unsubscribed addresses. Everyone else still waits in Approvals.
- Replies arrive through Resend inbound and show under Leads > Conversations. The AI reads each reply and does one of these:
  - answers questions from the program facts (commission and attribution window from the affiliate settings, the apply and pricing links);
  - marks "no thanks" as do-not-contact;
  - marks a decline as lost;
  - ignores out-of-office mails.
- Money, fees, contracts, exclusivity, legal or tax questions, and anything the facts do not cover, become a decision for you, and a phone call when the phone assistant is on. Answer it on the Phone tab or by phone, and the AI emails the creator your answer in the same thread.
- With "Answer creator replies without asking me" on, answers go out by themselves, up to 4 per conversation. Before sending, the code checks every AI answer again: one that mentions money or contracts, or a number that is not in the facts, waits for you. With the setting off, every answer waits in Approvals.

Setup:
1. Run the migration (it adds `marketing_messages`).
2. In Resend, set up receiving: a receiving address on your Resend domain, or a subdomain such as `reply.subveris.com` with its MX record pointing to Resend.
3. Set the Supabase secret `MARKETING_REPLY_TO` to that receiving address, so replies reach the AI instead of your own inbox. You can read every conversation on the Leads tab.
4. On the Resend webhook that already points to `.../marketing/webhooks/resend`, also tick the `email.received` event. If you make a new webhook instead, put its signing secret in `RESEND_WEBHOOK_SECRET`.
5. Deploy the `api` function and turn on the two settings under Autopilot when you are ready.


## 17. The Team tab: everything by itself

`/marketing` now opens on **Team**. It shows each agent as a member of a team (head of marketing, social media manager, video producer, newsletter editor, creator partnerships, SEO writer, SEO analyst, AI visibility analyst, analyst): what it does, when it runs, what it is doing now, what it did last, its results over 30 days, and what to fix when it is blocked. Code: `marketing-team.ts` (roster, switch, safety stops; pure), `marketing-learning.ts` (learning; pure), the Team part of `marketing.ts`, and `client/src/components/marketing/team-panel.tsx`.

**One switch: "Run everything by itself".** Turning it on stores your current Autopilot settings and agent modes, then turns on Autopilot with posts (at least 3 a week on every connected channel), the newsletter (also the first one), new guide pages, the AI visibility check, reels when possible, creator emails and creator replies. The Social agent goes to Automatic when a channel is connected; the others leave Manual. Turning it off brings back the stored settings. Nothing else is needed: the scheduled GitHub workflows run the work every day.

**Learning from earlier posts.** Each post carries its own tracking tag, so visits and sign-ups are counted per post (90 days). Topics are scored by sign-ups and visits per post:
- a topic with at least 5 visits or a sign-up comes back after 14 days, at most one post in three;
- a topic with no visits after 3 posts is rested;
- otherwise new search terms and new topics are tried, oldest first.
The prompt gets a short note of what worked and what did not, plus the best earlier post on that channel as an example not to copy. The newsletter gets the same notes. The Team tab shows the table "What the team learned". Only measured visits and sign-ups count; nothing is guessed.

**Safety stops** (checked before every run): creator emails stop after one spam complaint in 14 days or three bounces in 7 days; the newsletter stops after two complaints in 14 days, or when unsubscribes since the last newsletter reach 3 or 5% of the recipients. A stop turns off only that part, is logged, sent as a decision, and listed in the daily email.

**Stop link.** The daily email has a signed link (valid 45 days) to `/marketing/stop`, a page with one button that sets Stop everything. No login needed; the link only stops, it never starts anything.

**What stays with you:** the final Post tap on TikTok (platform rule), creators without a public business email, money and contract questions, and suggestions for existing pages.

No migration is needed: the switch, the stored settings and the safety notes live inside the existing `autopilot` config row.

**Checking emails to creators (on by default).** Team tab > "Let me check emails to creators first". First emails and follow-ups to creators then wait for the founder, even with "Run everything by itself" on (answers to creator replies still follow the "creator replies" setting). After each morning run that wrote creator emails, every admin gets one email listing each draft: the creator, platform, audience, the address, the subject and the exact text, with a **Send this email** and a **Don't send** button. A button opens `/marketing/approve`, which shows the email again; only the tap there sends it, so mail scanners that open links send nothing. The link is signed (UNSUBSCRIBE_TOKEN_SECRET), works for 7 days, is tied to that exact text (an edited draft must be approved in the app), works once, and sends nothing while marketing is stopped or email to creators is not set up (`MARKETING_REPLY_TO` is needed). Drafts also stay under Approvals. Approving by replying to the email is not supported: the sender of an email can be faked, a signed button cannot.

## 18. How the team thinks before it acts

Code: `marketing-strategy.ts` (stages, weekly plan, stored readings and look-backs), `marketing-judgment.ts` (editor, daily check, look-back; pure), the wiring in `marketing.ts` (`refreshStrategy`, `dailyCheck`, `editorReview`), and `client/src/components/marketing/strategy-panel.tsx` (Team tab).

**Order of a daily Autopilot run:**
1. **Measure** (weekly): followers on Facebook, Instagram, X and YouTube; reactions and comments on Facebook and X posts.
2. **Stage**: foundation, audience, conversation or conversion, from those numbers plus visits and sign-ups. The stage limits the kinds of posts (no questions to the audience before there is one, no sales posts before people come).
3. **Look back** (once per plan, when the plan ran 3 days or more): last week's plan next to what happened: each planned post written or not, where it went out, visits and sign-ups from its tracked link, reactions and comments where measured, followers before and after. Numbers that were not measured say "not measured". The strategist writes what worked, what did not and the lessons, in the same AI call as the new plan. Without AI only the measured facts are stored, without lessons. The last 8 look-backs are kept; the lessons of the latest 3 go into every plan, the daily check, the editor and the writers' brief ("What we learned").
4. **Weekly plan** (every 7 days, or when the stage changes): focus, posts with topic, kind and reason, what to avoid, the angle for creators.
5. **Daily check** (1 AI call): the head of marketing reads the work the rules planned for today, the posts of the last 10 days, the last run and the lessons, and may postpone items with a reason. It cannot add work, change topics or send anything. Finishing a newsletter and the daily limits are never postponed, and the same kind of work is not postponed more than 2 runs in a row. If the answer cannot be read, all work goes ahead. Postponed work and the reason are in the daily email and on the Team tab.
6. **Writing, then the editor** (1 extra AI call for all of the day's posts together, 1 per newsletter): the editor checks facts, the plan and stage, repetition against posts of the 30 days before today, and quality. It approves, rewrites once, or holds the item. Fixed rules on top of the AI: a draft sharing 60% or more of its words with an earlier post is held; a rewrite that adds a link or is too long for the channel is not used; when the editor cannot be asked, the item waits for approval instead of going out unchecked. A held item is never published or sent by Autopilot; it waits in Approvals with the editor's reason. Reels and creator emails are not reviewed by the editor (creator emails have their own check by email).

**AI budget.** The default "AI calls per run" is 12. Gemini's free plan counts calls, not words, so work is packed into as few calls as possible (`marketing-pack.ts`): each job keeps its own full instructions and gets its own answer, and a job the AI leaves out of the shared answer is written on its own.
- The posts of all channels of a day: 1 writing call and 1 editor call together, whatever the number of channels (it was 2 per channel). Second drafts of held posts are packed the same way.
- Creator and lead emails: 5 per AI call (it was 1 each). Up to 10 first messages, 10 follow-ups and 10 first emails after a creator search per run.
- Instagram search: up to 15 profiles per topic (one AI call with Google Search).
A run with 4 channels now uses 2 calls for posts, 1 for the check, 1 to 3 for creators and emails, and once a week 1 for the plan.

**Storage.** Everything lives in the `strategy` row of `marketing_config` (migration `20261222_000000_marketing_strategy.sql`). The daily check is stored in each run's `summary.check`; the editor's verdict in each item's `metadata.review` (and the first draft in `metadata.firstDraft` when it rewrote it).

### Not making the same mistake twice, and never getting stuck

**Mistakes the team avoids** (stored as `mistakes` in the `strategy` row, at most 20):
- The editor's rewrites and holds become rules ("LinkedIn: it promised a saving in euros…"). A repeat of an earlier post becomes "Do not repeat the point or opening of a recent post". Failures to check (no AI, unreadable answer) teach nothing and are not stored.
- Your changes in Approvals: an Autopilot post you edit (more than a typo) or reject is marked. Reject asks for an optional reason. On the next run one AI call (up to 5 changes) turns them into rules, based only on what you changed or wrote; a rejection without a reason that is not clear from the text gives no rule. Without AI, a rejection with a reason is kept as it is; edits wait for the next run.
- The same rule seen again counts up instead of being added twice (your wording replaces the editor's). The 5 rules seen most go to every writer (brief: "Mistakes to avoid") and to the editor, who checks the draft does not make them again. A rule seen 3 times or more is named in the weekly look-back for the strategist.
- Team tab > "Mistakes the team avoids": every rule with where it came from and how often; **Remove** deletes a wrong rule (`POST /marketing/strategy/mistakes/forget`). The daily email says when your changes produced new rules.

**Held items never stop the work:**
- When the editor holds a draft for a reason a writer can fix, the writer writes it again once with that reason, and the editor rereads it (2 extra AI calls, only then). If it is held again, it waits in Approvals.
- Held posts do not count toward the "7 posts wait for approval" stop, so posting goes on.
- Held items nobody approves within 3 days are set aside (status rejected, with the reason) at the start of the next run, so a held newsletter does not block the next one. The daily email says how many.

## 19. Goal mode: the first paying customers

Turn it on under Marketing > Team > Goal (default goal: 100 paying customers). Turning it on also turns the Autopilot on, unless marketing is stopped.

**What counts as a paying customer.** A Premium or Family plan that is active and has a Stripe subscription. A family counts once (its members share one Stripe subscription). Trials are shown apart and not counted. Admin accounts are left out, and so are accounts you mark as test accounts in the Goal card (the list shows every account on Premium or Family with its email). Test accounts are also left out of the funnel and the learning and never get the Premium email; changing the list starts the pace again from today's count. If the plans cannot be read, nothing is counted or guessed. Every run stores the day's count, so the pace (net new per week over 28 days) and the weeks left are measured, not estimated.

**The funnel (last 28 days).** Visits from the team's tagged links, new accounts, accounts that added a subscription, accounts at the free limit (3), and those sign-ups who pay now. The weakest step decides the team's focus (reach, sign-up, activation or conversion), and the goal, the count and that focus go into the team brief: the weekly plan, every writer and the editor see it.

**Research desk (weekly, 1 AI call).** Gemini with Google Search looks for recent statistics about subscriptions and spending. A statistic is kept only when its source is a page Google returned, the claim has a number, and that number is really on the page (the page is fetched and checked). At most 24 are kept, each for about a year. Writers may quote only these, with the source named; the editor treats any other number as a broken fact. Without facts, posts use no statistics.

**Channel playbooks.** Each writer gets the rules of its channel and stage. LinkedIn, for example: a hook before "see more", the founder's voice, one researched number with its source, no engagement bait, no link or sales pitch while the audience is being built, and a link only once the stage is conversion.

**Premium email (no AI).** A fixed text with the person's own numbers (how many subscriptions they track and what they cost a month, in euro only) and the prices from the pricing page. The founder approves the text once under Team > Goal; a new text version needs a new approval. It goes only to free users who turned on "Product news and tips", have had their account for 3 days and track a subscription. Never to paying customers (if the plans cannot be read, nobody gets it), never twice (a row in `marketing_conversion_emails` is claimed before sending), not to suppressed addresses, at most 20 a run, with the unsubscribe link and headers. It respects the stop switch and the Email agent's Manual mode. Its links carry the approval's campaign tag, so sign-ups and payments from it are counted for the Email agent.

**Opt-in.** Free users with at least one subscription see a small card on the dashboard: "Send me tips" turns on product news (with the consent time stored), "No thanks" hides it on that device.

**Learning from payments.** A paying customer from a post's link weighs 100, a sign-up 20, a visit 1, so topics that bring paying customers come back first.

**Setup.** Run `supabase/migrations/20261223_000000_marketing_goal.sql` in the Supabase SQL editor (new config keys `goal` and `research`, and the table `marketing_conversion_emails`), then deploy the API.

### Creator lists from a creator database

Instagram's API has no search by topic, so lists of thousands of creators come from creator databases (Modash, Influencers.club, HypeAuditor, Heepsy), exported as CSV. Marketing > Leads > Creator list reads such a file (username, profile link or email column required; name, first/last name, followers such as "48.2K", category and country when present; up to 5,000 rows, 5 MB). Creators already on the list (same email, or same account on the same platform) and unsubscribed emails are left out; every creator is saved as a creator lead (source csv, legitimate interest), those with an email also in a queue.

One general email (subject and text, editable, with a suggested default) is filled in per creator with `{first_name}` ("there" when the name is a brand, a handle or all capitals), `{name}`, `{handle}`, `{platform}`, `{followers}` (dropped with its words when unknown), `{topic}` ("money and apps" when unknown), `{commission}` (from the creator program settings) and `{apply_link}`; unknown placeholders are refused. No AI is used, so it costs nothing.

The queue becomes drafts in Approvals (action outreach_message, `metadata.creatorList`) at a slow start: 20 on the first day, 10 more each day, 100 at most (editable, at most 500), never more than the email agent's daily limit; at upload and on every Autopilot run. "Send today's list emails" sends up to 50 waiting ones in one click, each one to one through the normal outreach checks (suppressions, unanswered limit, daily limit, unsubscribe footer). Replies go through the normal AI conversation flow.

