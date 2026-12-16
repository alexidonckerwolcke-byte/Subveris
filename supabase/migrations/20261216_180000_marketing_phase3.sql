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
