-- Research pilot (docs/grant-evidence/pilot-protocol.md, section 7).
-- Nothing is recorded unless a person has joined the pilot with explicit consent
-- (research_participants row with withdrawn_at IS NULL). No email text, sender
-- addresses, names or browsing history are stored here.
-- Rows are written only by the API (service role); people can read their own rows.

CREATE TABLE IF NOT EXISTS public.research_participants (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  participant_code TEXT NOT NULL UNIQUE CHECK (participant_code ~ '^P-[0-9A-F]{8}$'),
  consent_version TEXT NOT NULL CHECK (char_length(consent_version) BETWEEN 1 AND 40),
  consented_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.research_participants IS 'People who joined the research pilot. participant_code is the only identifier used in exports.';

-- Each approved or dismissed email suggestion: what was detected, never the email itself.
CREATE TABLE IF NOT EXISTS public.research_candidate_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'dismissed')),
  channel TEXT NOT NULL CHECK (channel IN ('extension', 'web')),
  service_name TEXT NOT NULL CHECK (char_length(service_name) BETWEEN 1 AND 120),
  source TEXT CHECK (source IS NULL OR char_length(source) <= 60),
  subscription_id UUID REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  detected_amount NUMERIC(12, 2) CHECK (detected_amount IS NULL OR detected_amount >= 0),
  detected_currency TEXT CHECK (detected_currency IS NULL OR detected_currency ~ '^[A-Z]{3}$'),
  currency_detected BOOLEAN,
  detected_frequency TEXT CHECK (detected_frequency IS NULL OR detected_frequency IN ('weekly', 'monthly', 'quarterly', 'yearly')),
  detected_renewal_date DATE,
  message_age_days INTEGER CHECK (message_age_days IS NULL OR message_age_days BETWEEN 0 AND 4000),
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS research_candidate_reviews_user_idx ON public.research_candidate_reviews (user_id, reviewed_at DESC);

-- "Is this advice right?" answers.
CREATE TABLE IF NOT EXISTS public.research_advice_feedback (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recommendation_key TEXT NOT NULL CHECK (char_length(recommendation_key) BETWEEN 3 AND 200),
  opportunity_type TEXT NOT NULL CHECK (char_length(opportunity_type) BETWEEN 1 AND 40),
  subscription_id UUID REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('right', 'wrong', 'partly')),
  will_act TEXT CHECK (will_act IS NULL OR will_act IN ('yes', 'no', 'unsure')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, recommendation_key)
);

-- Weekly check-in: per subscription, used this week and on which devices.
CREATE TABLE IF NOT EXISTS public.research_weekly_checkins (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  used BOOLEAN NOT NULL,
  devices TEXT[] NOT NULL DEFAULT '{}'::TEXT[]
    CHECK (devices <@ ARRAY['computer', 'phone', 'tv', 'tablet', 'other']::TEXT[]),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, week_start, subscription_id)
);

ALTER TABLE public.research_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_candidate_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_advice_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_weekly_checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own research participation" ON public.research_participants;
CREATE POLICY "Users read own research participation" ON public.research_participants
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users read own candidate reviews" ON public.research_candidate_reviews;
CREATE POLICY "Users read own candidate reviews" ON public.research_candidate_reviews
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users read own advice feedback" ON public.research_advice_feedback;
CREATE POLICY "Users read own advice feedback" ON public.research_advice_feedback
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users read own weekly checkins" ON public.research_weekly_checkins;
CREATE POLICY "Users read own weekly checkins" ON public.research_weekly_checkins
  FOR SELECT USING (auth.uid() = user_id);
