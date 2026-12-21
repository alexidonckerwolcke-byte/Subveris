-- The marketing team's strategy: the weekly plan, the audience readings
-- (followers of the connected accounts) and the reactions on published posts,
-- kept in marketing_config under the key 'strategy'.
ALTER TABLE public.marketing_config DROP CONSTRAINT IF EXISTS marketing_config_key_check;
ALTER TABLE public.marketing_config
  ADD CONSTRAINT marketing_config_key_check CHECK (key IN ('weekly_report', 'ai_prices', 'autopilot', 'voice', 'reels', 'creators', 'strategy'));
