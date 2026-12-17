-- Subveris marketing: all eight migrations in order (Phase 1 to the phone assistant, reels and creator conversations). Safe to run more than once.
-- Paste into Supabase -> SQL Editor -> New query -> Run.
-- Generated from the eight files in supabase/migrations (those stay the source); kept outside that folder so it never runs as an extra migration.

-- ===== 20261216_000000_marketing_platform.sql =====
-- Marketing platform, Phase 1: CRM leads, approval queue, content drafts,
-- integrations, agent settings and an audit log.
-- Only the API (service role) reads or writes these tables: row-level security
-- is on and there are no policies for the public keys. The admin page at
-- /marketing reaches them through /api/marketing/*, which checks
-- MARKETING_ADMIN_USER_IDS. See docs/marketing-platform-plan.md.

CREATE TABLE IF NOT EXISTS public.marketing_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  kind TEXT NOT NULL DEFAULT 'person' CHECK (kind IN ('person', 'creator', 'company', 'publication', 'community')),
  email TEXT CHECK (email IS NULL OR char_length(email) <= 320),
  website TEXT CHECK (website IS NULL OR char_length(website) <= 500),
  platform TEXT CHECK (platform IS NULL OR char_length(platform) <= 40),
  handle TEXT CHECK (handle IS NULL OR char_length(handle) <= 200),
  audience_size INTEGER CHECK (audience_size IS NULL OR audience_size >= 0),
  country TEXT CHECK (country IS NULL OR char_length(country) <= 2),
  topics TEXT[] NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'csv', 'inbound', 'affiliate', 'youtube_api', 'referral')),
  lawful_basis TEXT NOT NULL DEFAULT 'legitimate_interest' CHECK (lawful_basis IN ('legitimate_interest', 'consent', 'contract')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'qualified', 'contacted', 'replied', 'negotiating', 'won', 'lost', 'do_not_contact')),
  score SMALLINT NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  score_reasons TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 4000),
  last_contacted_at TIMESTAMPTZ,
  next_follow_up_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS marketing_leads_email_key ON public.marketing_leads (lower(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS marketing_leads_status_score_idx ON public.marketing_leads (status, score DESC);
CREATE INDEX IF NOT EXISTS marketing_leads_follow_up_idx ON public.marketing_leads (next_follow_up_at) WHERE next_follow_up_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.marketing_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent TEXT NOT NULL CHECK (agent IN ('content', 'social', 'seo', 'leads', 'influencer', 'email')),
  action_type TEXT NOT NULL CHECK (char_length(action_type) BETWEEN 1 AND 60),
  platform TEXT CHECK (platform IS NULL OR char_length(platform) <= 40),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  lead_id UUID REFERENCES public.marketing_leads(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed')),
  execution TEXT NOT NULL DEFAULT 'by_hand' CHECK (execution IN ('by_hand', 'connected')),
  ai_generated BOOLEAN NOT NULL DEFAULT false,
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  decision_note TEXT CHECK (decision_note IS NULL OR char_length(decision_note) <= 1000),
  executed_at TIMESTAMPTZ,
  result_url TEXT CHECK (result_url IS NULL OR char_length(result_url) <= 500),
  error TEXT CHECK (error IS NULL OR char_length(error) <= 2000),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS marketing_actions_status_idx ON public.marketing_actions (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.marketing_integrations (
  provider TEXT PRIMARY KEY CHECK (char_length(provider) BETWEEN 1 AND 40),
  status TEXT NOT NULL DEFAULT 'not_connected' CHECK (status IN ('not_connected', 'connected', 'expired', 'error')),
  account_label TEXT CHECK (account_label IS NULL OR char_length(account_label) <= 200),
  scopes TEXT[] NOT NULL DEFAULT '{}',
  -- AES-GCM ciphertext (base64, iv:ciphertext) made with MARKETING_TOKEN_KEY. Never sent to the browser.
  access_token_encrypted TEXT,
  refresh_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 2000),
  connected_by UUID,
  connected_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.marketing_settings (
  agent TEXT PRIMARY KEY CHECK (agent IN ('content', 'social', 'seo', 'leads', 'influencer', 'email')),
  mode TEXT NOT NULL DEFAULT 'approval' CHECK (mode IN ('manual', 'approval', 'automatic')),
  daily_limit SMALLINT NOT NULL DEFAULT 5 CHECK (daily_limit BETWEEN 0 AND 100),
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.marketing_settings (agent) VALUES
  ('content'), ('social'), ('seo'), ('leads'), ('influencer'), ('email')
ON CONFLICT (agent) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.marketing_audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID,
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  entity TEXT NOT NULL CHECK (char_length(entity) BETWEEN 1 AND 40),
  entity_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS marketing_audit_log_created_idx ON public.marketing_audit_log (created_at DESC);

-- Counts AI calls per day so the API can cap spend.
CREATE TABLE IF NOT EXISTS public.marketing_ai_usage (
  day DATE PRIMARY KEY,
  calls INTEGER NOT NULL DEFAULT 0 CHECK (calls >= 0)
);

CREATE OR REPLACE FUNCTION public.marketing_take_ai_call(p_limit INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  used INTEGER;
BEGIN
  INSERT INTO public.marketing_ai_usage (day, calls) VALUES (current_date, 1)
  ON CONFLICT (day) DO UPDATE SET calls = public.marketing_ai_usage.calls + 1
  WHERE public.marketing_ai_usage.calls < p_limit
  RETURNING calls INTO used;
  RETURN used IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.marketing_take_ai_call(INTEGER) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.marketing_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_ai_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.marketing_leads, public.marketing_actions, public.marketing_integrations,
  public.marketing_settings, public.marketing_audit_log, public.marketing_ai_usage FROM anon, authenticated;

-- ===== 20261216_120000_marketing_phase2.sql =====
-- Marketing platform, Phase 2: OAuth connections (Google, LinkedIn),
-- scheduled publishing of approved posts.
-- Same rule as Phase 1: only the API (service role) reads or writes these tables.

-- One row per started "Connect" click. Single use, valid for 10 minutes.
CREATE TABLE IF NOT EXISTS public.marketing_oauth_states (
  state_hash TEXT PRIMARY KEY CHECK (char_length(state_hash) = 64),
  provider TEXT NOT NULL CHECK (provider IN ('google', 'linkedin')),
  user_id UUID NOT NULL,
  code_verifier TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS marketing_oauth_states_expires_idx ON public.marketing_oauth_states (expires_at);

-- The connected account's id on the platform (LinkedIn member URN) and
-- picked resources such as the Search Console site or GA4 property.
ALTER TABLE public.marketing_integrations ADD COLUMN IF NOT EXISTS account_id TEXT;
ALTER TABLE public.marketing_integrations ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Approved posts can wait for a publish time; the hourly job publishes them.
ALTER TABLE public.marketing_actions ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS marketing_actions_publish_due_idx ON public.marketing_actions (publish_at) WHERE status = 'approved' AND publish_at IS NOT NULL;

ALTER TABLE public.marketing_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_oauth_states FROM anon, authenticated;

-- ===== 20261216_180000_marketing_phase3.sql =====
-- Marketing platform, Phase 3: agents (SEO, influencer, email).
-- Same rule as before: only the API (service role) reads or writes the marketing tables.

-- Addresses that must never get marketing email again: they unsubscribed,
-- bounced, complained, or the admin added them by hand.
CREATE TABLE IF NOT EXISTS public.marketing_suppressions (
  email TEXT PRIMARY KEY CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 320),
  reason TEXT NOT NULL CHECK (reason IN ('unsubscribed', 'bounced', 'complained', 'manual')),
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per marketing email sent (or being sent) for an approval-queue item.
-- The unique key makes a second click or a retry skip people who already got it.
CREATE TABLE IF NOT EXISTS public.marketing_email_sends (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_id UUID NOT NULL REFERENCES public.marketing_actions(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL CHECK (recipient_email = lower(recipient_email)),
  kind TEXT NOT NULL CHECK (kind IN ('outreach', 'newsletter')),
  user_id UUID,
  lead_id UUID REFERENCES public.marketing_leads(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  provider_message_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (action_id, recipient_email)
);
CREATE INDEX IF NOT EXISTS marketing_email_sends_created_idx ON public.marketing_email_sends (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS marketing_email_sends_lead_idx ON public.marketing_email_sends (lead_id) WHERE lead_id IS NOT NULL;

-- Each agent run (by the weekly job or "Run now") and what it did.
CREATE TABLE IF NOT EXISTS public.marketing_agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent TEXT NOT NULL CHECK (agent IN ('seo', 'influencer')),
  trigger TEXT NOT NULL CHECK (trigger IN ('admin', 'schedule')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'skipped', 'failed')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_agent_runs_agent_idx ON public.marketing_agent_runs (agent, created_at DESC);

-- Agent options (influencer search topics and country).
ALTER TABLE public.marketing_settings ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb;

-- SEO suggestions carry their query, page and numbers; dedupe_key stops the agent
-- from suggesting the same thing twice.
ALTER TABLE public.marketing_actions ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.marketing_actions ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
CREATE INDEX IF NOT EXISTS marketing_actions_dedupe_idx ON public.marketing_actions (dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Creator leads: the YouTube channel they came from, and the affiliate
-- application they are linked to once they apply.
ALTER TABLE public.marketing_leads ADD COLUMN IF NOT EXISTS youtube_channel_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS marketing_leads_youtube_channel_idx ON public.marketing_leads (youtube_channel_id) WHERE youtube_channel_id IS NOT NULL;
ALTER TABLE public.marketing_leads ADD COLUMN IF NOT EXISTS affiliate_id UUID REFERENCES public.affiliates(id) ON DELETE SET NULL;

-- Product news: off for everyone until the user turns it on in Settings.
ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS product_news BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS product_news_consent_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS notification_preferences_product_news_idx ON public.notification_preferences (user_id) WHERE product_news;

ALTER TABLE public.marketing_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_email_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_agent_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_suppressions FROM anon, authenticated;
REVOKE ALL ON public.marketing_email_sends FROM anon, authenticated;
REVOKE ALL ON public.marketing_agent_runs FROM anon, authenticated;

-- ===== 20261216_220000_marketing_phase4.sql =====
-- Marketing platform, Phase 4: results, AI cost and the weekly report.
-- Same rule as before: only the API (service role) reads or writes the marketing tables.

-- One row per AI draft request: what it was for and how many tokens it used.
-- Tokens come from the AI provider when it reports them; otherwise they are
-- estimated from the text length (tokens_estimated = true).
CREATE TABLE IF NOT EXISTS public.marketing_ai_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose TEXT NOT NULL CHECK (char_length(purpose) BETWEEN 1 AND 60),
  agent TEXT,
  provider TEXT,
  model TEXT,
  status TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  tokens_estimated BOOLEAN NOT NULL DEFAULT true,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_ai_calls_created_idx ON public.marketing_ai_calls (created_at DESC);

-- Small admin settings: the weekly report switch and the AI prices used for cost estimates.
CREATE TABLE IF NOT EXISTS public.marketing_config (
  key TEXT PRIMARY KEY CHECK (key IN ('weekly_report', 'ai_prices')),
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per weekly report. The unique week stops the job from sending twice.
CREATE TABLE IF NOT EXISTS public.marketing_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start DATE NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  recipients INTEGER NOT NULL DEFAULT 0,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Visits from tagged campaign links (utm_campaign = mkt-<agent>-<8 hex>), counted
-- per day. No visitor identifier, IP address or cookie is stored.
CREATE TABLE IF NOT EXISTS public.marketing_campaign_visits (
  campaign TEXT NOT NULL CHECK (campaign ~ '^mkt-[a-z]+-[0-9a-f]{8}$'),
  day DATE NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0 CHECK (visits >= 0),
  PRIMARY KEY (campaign, day)
);

CREATE OR REPLACE FUNCTION public.marketing_count_visit(p_campaign TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.marketing_campaign_visits (campaign, day, visits)
  VALUES (p_campaign, (now() AT TIME ZONE 'utc')::date, 1)
  ON CONFLICT (campaign, day) DO UPDATE SET visits = public.marketing_campaign_visits.visits + 1;
END;
$$;
REVOKE ALL ON FUNCTION public.marketing_count_visit(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketing_count_visit(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.marketing_take_ai_call(INTEGER) TO service_role;

-- Sign-ups that came from a campaign link. Only stored when the visitor allowed
-- marketing cookies; removed with the account.
CREATE TABLE IF NOT EXISTS public.marketing_signup_attributions (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  campaign TEXT NOT NULL CHECK (campaign ~ '^mkt-[a-z]+-[0-9a-f]{8}$'),
  landed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_signup_attributions_campaign_idx ON public.marketing_signup_attributions (campaign, created_at DESC);

ALTER TABLE public.marketing_ai_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_campaign_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_signup_attributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_ai_calls FROM anon, authenticated;
REVOKE ALL ON public.marketing_config FROM anon, authenticated;
REVOKE ALL ON public.marketing_reports FROM anon, authenticated;
REVOKE ALL ON public.marketing_campaign_visits FROM anon, authenticated;
REVOKE ALL ON public.marketing_signup_attributions FROM anon, authenticated;

-- ===== 20261217_000000_marketing_autopilot.sql =====
-- Marketing platform, Phase 5: Autopilot.
-- A daily job plans the day's marketing work and hands each task to an agent.
-- Same rule as before: only the API (service role) reads or writes the marketing tables.

-- The Autopilot settings (on/off, stop switch, cadence) live in marketing_config.
ALTER TABLE public.marketing_config DROP CONSTRAINT IF EXISTS marketing_config_key_check;
ALTER TABLE public.marketing_config
  ADD CONSTRAINT marketing_config_key_check CHECK (key IN ('weekly_report', 'ai_prices', 'autopilot'));

-- One row per Autopilot run: what it planned, what each agent did and why
-- something was skipped. The unique day stops the daily job from running twice.
CREATE TABLE IF NOT EXISTS public.marketing_autopilot_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  day DATE NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('schedule', 'admin')),
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed', 'skipped')),
  tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT CHECK (error IS NULL OR char_length(error) <= 2000),
  digest_sent_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS marketing_autopilot_runs_day_key ON public.marketing_autopilot_runs (day) WHERE trigger = 'schedule';
CREATE INDEX IF NOT EXISTS marketing_autopilot_runs_created_idx ON public.marketing_autopilot_runs (created_at DESC);

ALTER TABLE public.marketing_autopilot_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_autopilot_runs FROM anon, authenticated;

-- ===== 20261218_000000_marketing_seo_pages.sql =====
-- Marketing: new SEO pages (written by AI, published by a GitHub workflow after
-- the type check, tests and build pass) and the weekly AI visibility check.
-- Same rule as before: only the API (service role) reads or writes the marketing tables.

-- One row per page the SEO agent wrote. 'ready' means it was handed to the
-- publish workflow; the workflow reports 'published' or 'failed'. An admin can
-- take a page down: 'remove_requested' until the workflow removed the file.
CREATE TABLE IF NOT EXISTS public.marketing_seo_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  path TEXT NOT NULL CHECK (char_length(path) <= 70 AND path ~ '^/cancel-[a-z0-9]+(-[a-z0-9]+)*$'),
  topic TEXT NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 80),
  source TEXT CHECK (source IS NULL OR char_length(source) <= 30),
  status TEXT NOT NULL CHECK (status IN ('ready', 'published', 'failed', 'remove_requested', 'removed')),
  guide JSONB,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  commit_sha TEXT CHECK (commit_sha IS NULL OR commit_sha ~ '^[0-9a-f]{7,40}$'),
  published_at TIMESTAMPTZ,
  removed_at TIMESTAMPTZ,
  remove_requested_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- A path can be live (or on its way) only once.
CREATE UNIQUE INDEX IF NOT EXISTS marketing_seo_pages_live_path_key
  ON public.marketing_seo_pages (path) WHERE status IN ('ready', 'published', 'remove_requested');
CREATE INDEX IF NOT EXISTS marketing_seo_pages_created_idx ON public.marketing_seo_pages (created_at DESC);

ALTER TABLE public.marketing_seo_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_seo_pages FROM anon, authenticated;

-- One row per question of the weekly AI visibility check: did Google's AI
-- answer (Gemini with Google Search) name Subveris or cite subveris.com?
CREATE TABLE IF NOT EXISTS public.marketing_ai_visibility (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_on DATE NOT NULL,
  question TEXT NOT NULL CHECK (char_length(question) BETWEEN 1 AND 200),
  status TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
  mentioned BOOLEAN NOT NULL DEFAULT false,
  cited BOOLEAN NOT NULL DEFAULT false,
  cited_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  other_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT CHECK (error IS NULL OR char_length(error) <= 500),
  model TEXT CHECK (model IS NULL OR char_length(model) <= 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_ai_visibility_created_idx ON public.marketing_ai_visibility (created_at DESC);

ALTER TABLE public.marketing_ai_visibility ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_ai_visibility FROM anon, authenticated;

-- ===== 20261219_000000_marketing_social.sql =====
-- Marketing Stage 2: Facebook Page, X and TikTok connections.
-- Sign-ins for the new platforms use the same single-use state table.
-- Their tokens go in marketing_integrations (already accepts any provider name),
-- encrypted with MARKETING_TOKEN_KEY like Google and LinkedIn.

ALTER TABLE public.marketing_oauth_states DROP CONSTRAINT IF EXISTS marketing_oauth_states_provider_check;
ALTER TABLE public.marketing_oauth_states ADD CONSTRAINT marketing_oauth_states_provider_check
  CHECK (provider IN ('google', 'linkedin', 'facebook', 'x', 'tiktok'));

-- ===== 20261220_000000_marketing_assistant.sql =====
-- Marketing assistant: phone calls (Twilio), decisions the founder makes by
-- phone or on the Marketing page, reels, and creator email conversations.
-- Same rule as before: only the API (service role) reads or writes these tables.

ALTER TABLE public.marketing_config DROP CONSTRAINT IF EXISTS marketing_config_key_check;
ALTER TABLE public.marketing_config
  ADD CONSTRAINT marketing_config_key_check CHECK (key IN ('weekly_report', 'ai_prices', 'autopilot', 'voice', 'reels', 'creators'));

-- One row per phone call, or per alert waiting for a call. 'waiting': quiet hours
-- or another call is going on; 'merged': told in another call (merged_into).
CREATE TABLE IF NOT EXISTS public.marketing_voice_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  kind TEXT CHECK (kind IS NULL OR kind IN ('failure', 'decision', 'test', 'inbound')),
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 1000),
  alert_key TEXT CHECK (alert_key IS NULL OR char_length(alert_key) <= 120),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'calling', 'in_progress', 'completed', 'no_answer', 'failed', 'sms_sent', 'skipped', 'merged')),
  merged_into UUID REFERENCES public.marketing_voice_calls(id) ON DELETE SET NULL,
  twilio_call_sid TEXT CHECK (twilio_call_sid IS NULL OR char_length(twilio_call_sid) <= 64),
  verified BOOLEAN NOT NULL DEFAULT false,
  pin_attempts INTEGER NOT NULL DEFAULT 0,
  turns INTEGER NOT NULL DEFAULT 0,
  transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS marketing_voice_calls_created_idx ON public.marketing_voice_calls (created_at DESC);
CREATE INDEX IF NOT EXISTS marketing_voice_calls_status_idx ON public.marketing_voice_calls (status);
CREATE INDEX IF NOT EXISTS marketing_voice_calls_alert_idx ON public.marketing_voice_calls (alert_key, created_at DESC);

ALTER TABLE public.marketing_voice_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_voice_calls FROM anon, authenticated;

-- Questions only the founder can answer (a creator asks for money, a contract...).
CREATE TABLE IF NOT EXISTS public.marketing_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('creator', 'general')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  details TEXT CHECK (details IS NULL OR char_length(details) <= 4000),
  lead_id UUID REFERENCES public.marketing_leads(id) ON DELETE SET NULL,
  conversation_id UUID,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'decided', 'dismissed')),
  decision TEXT CHECK (decision IS NULL OR char_length(decision) <= 1000),
  decided_via TEXT CHECK (decided_via IS NULL OR decided_via IN ('phone', 'page')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS marketing_decisions_status_idx ON public.marketing_decisions (status, created_at);

ALTER TABLE public.marketing_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_decisions FROM anon, authenticated;

-- Instagram connects through the same Meta app as Facebook.
ALTER TABLE public.marketing_oauth_states DROP CONSTRAINT IF EXISTS marketing_oauth_states_provider_check;
ALTER TABLE public.marketing_oauth_states ADD CONSTRAINT marketing_oauth_states_provider_check
  CHECK (provider IN ('google', 'linkedin', 'facebook', 'instagram', 'x', 'tiktok'));

-- Reels: Autopilot writes the script, the reels workflow (GitHub Actions)
-- renders the video and uploads it to the marketing-media bucket.
CREATE TABLE IF NOT EXISTS public.marketing_reels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic TEXT NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 300),
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'nl', 'fr')),
  status TEXT NOT NULL DEFAULT 'ready_to_render' CHECK (status IN ('ready_to_render', 'rendering', 'rendered', 'failed')),
  source TEXT NOT NULL DEFAULT 'autopilot' CHECK (source IN ('autopilot', 'admin')),
  script JSONB NOT NULL,
  channels TEXT[] NOT NULL DEFAULT '{}',
  video_path TEXT CHECK (video_path IS NULL OR char_length(video_path) <= 200),
  video_url TEXT CHECK (video_url IS NULL OR char_length(video_url) <= 1000),
  duration_sec NUMERIC(6, 2),
  bytes INTEGER,
  render_attempts INTEGER NOT NULL DEFAULT 0,
  render_started_at TIMESTAMPTZ,
  error TEXT CHECK (error IS NULL OR char_length(error) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rendered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS marketing_reels_status_idx ON public.marketing_reels (status, created_at);

ALTER TABLE public.marketing_reels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_reels FROM anon, authenticated;

-- Rendered reels. Public: Facebook and Instagram fetch the video from its link.
-- Only the API makes upload links (service role); there are no storage policies,
-- so nobody else can upload or change files.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('marketing-media', 'marketing-media', true, 52428800, ARRAY['video/mp4'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 52428800, allowed_mime_types = ARRAY['video/mp4'];

-- Creators found by Instagram username (Business Discovery).
ALTER TABLE public.marketing_leads DROP CONSTRAINT IF EXISTS marketing_leads_source_check;
ALTER TABLE public.marketing_leads ADD CONSTRAINT marketing_leads_source_check
  CHECK (source IN ('manual', 'csv', 'inbound', 'affiliate', 'youtube_api', 'referral', 'instagram_api'));

-- Email conversations with leads: what was sent and every reply that came back
-- (Resend inbound). provider_id makes a retried webhook a no-op.
CREATE TABLE IF NOT EXISTS public.marketing_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID REFERENCES public.marketing_leads(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  from_email TEXT CHECK (from_email IS NULL OR char_length(from_email) <= 320),
  subject TEXT CHECK (subject IS NULL OR char_length(subject) <= 300),
  body TEXT NOT NULL CHECK (char_length(body) <= 20000),
  provider_id TEXT UNIQUE CHECK (provider_id IS NULL OR char_length(provider_id) <= 200),
  message_id TEXT CHECK (message_id IS NULL OR char_length(message_id) <= 400),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'answered', 'waiting', 'needs_you', 'closed', 'ignored', 'unmatched', 'failed', 'sent')),
  intent TEXT CHECK (intent IS NULL OR char_length(intent) <= 40),
  summary TEXT CHECK (summary IS NULL OR char_length(summary) <= 500),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  action_id UUID REFERENCES public.marketing_actions(id) ON DELETE SET NULL,
  decision_id UUID REFERENCES public.marketing_decisions(id) ON DELETE SET NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_messages_lead_idx ON public.marketing_messages (lead_id, created_at);
CREATE INDEX IF NOT EXISTS marketing_messages_status_idx ON public.marketing_messages (status, created_at);

ALTER TABLE public.marketing_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_messages FROM anon, authenticated;
