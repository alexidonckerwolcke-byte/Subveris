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
