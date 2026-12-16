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
