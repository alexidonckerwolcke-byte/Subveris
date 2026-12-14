-- In-app reviews: a star rating and "what should change", one row per review.
-- Rows are written only by the API (service role). Read them in the Supabase
-- dashboard: Table Editor -> app_feedback (newest first on created_at).

CREATE TABLE IF NOT EXISTS public.app_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email TEXT,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  what_to_change TEXT CHECK (what_to_change IS NULL OR char_length(what_to_change) <= 2000),
  source TEXT NOT NULL DEFAULT 'popup' CHECK (source IN ('popup', 'menu')),
  page TEXT CHECK (page IS NULL OR char_length(page) <= 200),
  plan_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_feedback IS 'In-app reviews: 1-5 stars and what the user would change.';
COMMENT ON COLUMN public.app_feedback.source IS 'popup = asked automatically after a few minutes of use; menu = opened from the account menu.';

CREATE INDEX IF NOT EXISTS app_feedback_created_at_idx ON public.app_feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS app_feedback_user_created_idx ON public.app_feedback (user_id, created_at DESC);

ALTER TABLE public.app_feedback ENABLE ROW LEVEL SECURITY;

-- Users may read their own reviews; nobody writes through the public API keys.
DROP POLICY IF EXISTS "Users read own feedback" ON public.app_feedback;
CREATE POLICY "Users read own feedback" ON public.app_feedback
  FOR SELECT USING (auth.uid() = user_id);
