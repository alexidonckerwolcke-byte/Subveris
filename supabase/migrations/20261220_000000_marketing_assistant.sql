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
