-- Marketing Stage 2: Facebook Page, X and TikTok connections.
-- Sign-ins for the new platforms use the same single-use state table.
-- Their tokens go in marketing_integrations (already accepts any provider name),
-- encrypted with MARKETING_TOKEN_KEY like Google and LinkedIn.

ALTER TABLE public.marketing_oauth_states DROP CONSTRAINT IF EXISTS marketing_oauth_states_provider_check;
ALTER TABLE public.marketing_oauth_states ADD CONSTRAINT marketing_oauth_states_provider_check
  CHECK (provider IN ('google', 'linkedin', 'facebook', 'x', 'tiktok'));

