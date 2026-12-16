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
