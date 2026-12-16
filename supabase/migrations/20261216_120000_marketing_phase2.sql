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
