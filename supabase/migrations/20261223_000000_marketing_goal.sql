-- Goal mode: "first 100 paying customers".
-- - marketing_config gets the keys 'goal' (the target and the daily count of
--   paying customers) and 'research' (statistics found with Google Search,
--   each with its source).
-- - marketing_conversion_emails: one row per user who got the Premium email,
--   so nobody gets it twice. Only users who turned on "Product news and tips".
ALTER TABLE public.marketing_config DROP CONSTRAINT IF EXISTS marketing_config_key_check;
ALTER TABLE public.marketing_config
  ADD CONSTRAINT marketing_config_key_check CHECK (key IN ('weekly_report', 'ai_prices', 'autopilot', 'voice', 'reels', 'creators', 'strategy', 'goal', 'research'));

CREATE TABLE IF NOT EXISTS public.marketing_conversion_emails (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed', 'skipped')),
  provider_message_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_conversion_emails_created_idx ON public.marketing_conversion_emails (created_at DESC);

ALTER TABLE public.marketing_conversion_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_conversion_emails FROM anon, authenticated;
