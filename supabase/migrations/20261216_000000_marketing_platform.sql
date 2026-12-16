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
