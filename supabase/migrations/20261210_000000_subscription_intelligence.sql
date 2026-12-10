-- Subscription Intelligence foundation
--
-- 1. subscription_usage_daily   : one aggregated row per subscription, user and day
--                                 (active / idle / background seconds). Powers usage
--                                 history, trends, decline detection and cost per use.
-- 2. usage_sync_events          : idempotency keys for extension heartbeats, so a retried
--                                 request can never be counted twice.
-- 3. usage_tracking_status      : when the browser extension was first/last seen per user,
--                                 used to tell "not used" apart from "not measured".
-- 4. subscription_history       : automatic audit trail (created, price, billing, status,
--                                 rename) written by a trigger, powering price intelligence
--                                 and the subscription timeline.
-- 5. savings_recommendation_actions : dismiss / snooze / act on savings recommendations and
--                                 verify that the saving was achieved.
-- 6. notification_preferences   : granular smart-notification settings.
-- 7. notification_log           : dedupe log so the same alert is never sent twice.
-- 8. family_member_privacy      : what a family member shares with the household.
-- 9. purge_expired_intelligence_data() : data retention.

-- ---------------------------------------------------------------------------
-- 1. Daily usage
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_usage_daily (
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL,
  active_seconds INTEGER NOT NULL DEFAULT 0 CHECK (active_seconds >= 0 AND active_seconds <= 86400),
  idle_seconds INTEGER NOT NULL DEFAULT 0 CHECK (idle_seconds >= 0 AND idle_seconds <= 86400),
  background_seconds INTEGER NOT NULL DEFAULT 0 CHECK (background_seconds >= 0 AND background_seconds <= 86400),
  sessions INTEGER NOT NULL DEFAULT 0 CHECK (sessions >= 0),
  manual_sessions INTEGER NOT NULL DEFAULT 0 CHECK (manual_sessions >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_usage_daily_user_date
  ON public.subscription_usage_daily (user_id, usage_date DESC);

ALTER TABLE public.subscription_usage_daily ENABLE ROW LEVEL SECURITY;
-- Older drafts of this function returned BOOLEAN.
DROP FUNCTION IF EXISTS public.record_subscription_usage(TEXT, UUID, UUID, DATE, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER);

DROP POLICY IF EXISTS "Users can read own daily usage" ON public.subscription_usage_daily;
CREATE POLICY "Users can read own daily usage" ON public.subscription_usage_daily
  FOR SELECT USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 2. Idempotency keys
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage_sync_events (
  event_id TEXT PRIMARY KEY CHECK (char_length(event_id) BETWEEN 8 AND 128),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_usage_sync_events_received ON public.usage_sync_events (received_at);
ALTER TABLE public.usage_sync_events ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Tracking status
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage_tracking_status (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_seen_date DATE NOT NULL,
  last_seen_date DATE NOT NULL,
  extension_version TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.usage_tracking_status ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read own tracking status" ON public.usage_tracking_status;
CREATE POLICY "Users can read own tracking status" ON public.usage_tracking_status
  FOR SELECT USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.touch_usage_tracking(
  p_user_id UUID,
  p_date DATE,
  p_version TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  INSERT INTO public.usage_tracking_status (user_id, first_seen_date, last_seen_date, extension_version, updated_at)
  VALUES (p_user_id, p_date, p_date, left(p_version, 32), now())
  ON CONFLICT (user_id) DO UPDATE SET
    first_seen_date = LEAST(public.usage_tracking_status.first_seen_date, EXCLUDED.first_seen_date),
    last_seen_date = GREATEST(public.usage_tracking_status.last_seen_date, EXCLUDED.last_seen_date),
    extension_version = COALESCE(EXCLUDED.extension_version, public.usage_tracking_status.extension_version),
    updated_at = now();
$$;

-- Atomically record usage. Returns the day's new active-seconds total for this
-- subscription and user, or -1 when the event id was already processed (duplicate).
CREATE OR REPLACE FUNCTION public.record_subscription_usage(
  p_event_id TEXT,
  p_user_id UUID,
  p_subscription_id UUID,
  p_usage_date DATE,
  p_active_seconds INTEGER,
  p_idle_seconds INTEGER,
  p_background_seconds INTEGER,
  p_sessions INTEGER,
  p_manual_sessions INTEGER DEFAULT 0
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inserted INTEGER;
  v_total INTEGER;
BEGIN
  IF p_event_id IS NOT NULL THEN
    INSERT INTO public.usage_sync_events (event_id, user_id)
    VALUES (p_event_id, p_user_id)
    ON CONFLICT (event_id) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF v_inserted = 0 THEN
      RETURN -1;
    END IF;
  END IF;

  INSERT INTO public.subscription_usage_daily AS d (
    subscription_id, user_id, usage_date, active_seconds, idle_seconds, background_seconds, sessions, manual_sessions
  ) VALUES (
    p_subscription_id,
    p_user_id,
    p_usage_date,
    LEAST(GREATEST(COALESCE(p_active_seconds, 0), 0), 86400),
    LEAST(GREATEST(COALESCE(p_idle_seconds, 0), 0), 86400),
    LEAST(GREATEST(COALESCE(p_background_seconds, 0), 0), 86400),
    GREATEST(COALESCE(p_sessions, 0), 0),
    GREATEST(COALESCE(p_manual_sessions, 0), 0)
  )
  ON CONFLICT (subscription_id, user_id, usage_date) DO UPDATE SET
    active_seconds = LEAST(d.active_seconds + EXCLUDED.active_seconds, 86400),
    idle_seconds = LEAST(d.idle_seconds + EXCLUDED.idle_seconds, 86400),
    background_seconds = LEAST(d.background_seconds + EXCLUDED.background_seconds, 86400),
    sessions = d.sessions + EXCLUDED.sessions,
    manual_sessions = d.manual_sessions + EXCLUDED.manual_sessions,
    updated_at = now()
  RETURNING d.active_seconds INTO v_total;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.record_subscription_usage(TEXT, UUID, UUID, DATE, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.touch_usage_tracking(UUID, DATE, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_subscription_usage(TEXT, UUID, UUID, DATE, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.touch_usage_tracking(UUID, DATE, TEXT) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Subscription history (written by trigger, never by the client)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('created', 'price_change', 'billing_change', 'status_change', 'renamed')),
  old_amount NUMERIC(12, 2),
  new_amount NUMERIC(12, 2),
  old_currency TEXT,
  new_currency TEXT,
  old_frequency TEXT,
  new_frequency TEXT,
  old_status TEXT,
  new_status TEXT,
  old_name TEXT,
  new_name TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_subscription_history_user ON public.subscription_history (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_history_subscription ON public.subscription_history (subscription_id, occurred_at DESC);

ALTER TABLE public.subscription_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read own subscription history" ON public.subscription_history;
CREATE POLICY "Users can read own subscription history" ON public.subscription_history
  FOR SELECT USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.record_subscription_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Pending detected rows become a real subscription only once approved.
    IF COALESCE(NEW.is_detected, FALSE) = FALSE THEN
      INSERT INTO public.subscription_history (subscription_id, user_id, event_type, new_amount, new_currency, new_frequency, new_status, new_name)
      VALUES (NEW.id, NEW.user_id, 'created', NEW.amount, NEW.currency, NEW.frequency, NEW.status, NEW.name);
    END IF;
    RETURN NEW;
  END IF;

  IF COALESCE(OLD.is_detected, FALSE) = TRUE AND COALESCE(NEW.is_detected, FALSE) = FALSE THEN
    INSERT INTO public.subscription_history (subscription_id, user_id, event_type, new_amount, new_currency, new_frequency, new_status, new_name)
    VALUES (NEW.id, NEW.user_id, 'created', NEW.amount, NEW.currency, NEW.frequency, NEW.status, NEW.name);
    RETURN NEW;
  END IF;

  IF NEW.amount IS DISTINCT FROM OLD.amount OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    INSERT INTO public.subscription_history (subscription_id, user_id, event_type, old_amount, new_amount, old_currency, new_currency, old_frequency, new_frequency)
    VALUES (NEW.id, NEW.user_id, 'price_change', OLD.amount, NEW.amount, OLD.currency, NEW.currency, OLD.frequency, NEW.frequency);
  ELSIF NEW.frequency IS DISTINCT FROM OLD.frequency THEN
    INSERT INTO public.subscription_history (subscription_id, user_id, event_type, old_amount, new_amount, old_currency, new_currency, old_frequency, new_frequency)
    VALUES (NEW.id, NEW.user_id, 'billing_change', OLD.amount, NEW.amount, OLD.currency, NEW.currency, OLD.frequency, NEW.frequency);
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.subscription_history (subscription_id, user_id, event_type, old_status, new_status)
    VALUES (NEW.id, NEW.user_id, 'status_change', OLD.status, NEW.status);
  END IF;

  IF NEW.name IS DISTINCT FROM OLD.name THEN
    INSERT INTO public.subscription_history (subscription_id, user_id, event_type, old_name, new_name)
    VALUES (NEW.id, NEW.user_id, 'renamed', OLD.name, NEW.name);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS subscriptions_record_history ON public.subscriptions;
CREATE TRIGGER subscriptions_record_history
AFTER INSERT OR UPDATE OF amount, currency, frequency, status, name, is_detected ON public.subscriptions
FOR EACH ROW
EXECUTE FUNCTION public.record_subscription_history();

-- Baseline for existing subscriptions so price changes from today on are detected.
INSERT INTO public.subscription_history (subscription_id, user_id, event_type, new_amount, new_currency, new_frequency, new_status, new_name, occurred_at)
SELECT s.id, s.user_id, 'created', s.amount, s.currency, s.frequency, s.status, s.name, COALESCE(s.created_at, now())
FROM public.subscriptions s
WHERE COALESCE(s.is_detected, FALSE) = FALSE
  AND NOT EXISTS (SELECT 1 FROM public.subscription_history h WHERE h.subscription_id = s.id);

-- ---------------------------------------------------------------------------
-- 5. Savings recommendation actions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.savings_recommendation_actions (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recommendation_key TEXT NOT NULL CHECK (char_length(recommendation_key) BETWEEN 3 AND 200),
  action TEXT NOT NULL CHECK (action IN ('dismissed', 'acted', 'snoozed')),
  title TEXT,
  subscription_id UUID REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  baseline_monthly_amount NUMERIC(12, 2),
  expected_monthly_savings NUMERIC(12, 2),
  currency TEXT,
  snoozed_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, recommendation_key)
);
ALTER TABLE public.savings_recommendation_actions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read own recommendation actions" ON public.savings_recommendation_actions;
CREATE POLICY "Users can read own recommendation actions" ON public.savings_recommendation_actions
  FOR SELECT USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 6. Smart notification preferences
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS price_increase_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS usage_decline_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS unused_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS renewal_reminders BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS savings_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS monthly_report BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS renewal_reminder_days SMALLINT NOT NULL DEFAULT 3 CHECK (renewal_reminder_days BETWEEN 1 AND 14),
  ADD COLUMN IF NOT EXISTS minimum_alert_amount NUMERIC(8, 2) NOT NULL DEFAULT 1 CHECK (minimum_alert_amount BETWEEN 0 AND 100);

-- ---------------------------------------------------------------------------
-- 7. Notification dedupe log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_log (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL,
  category TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notification_log_sent ON public.notification_log (sent_at);
ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read own notification log" ON public.notification_log;
CREATE POLICY "Users can read own notification log" ON public.notification_log
  FOR SELECT USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 8. Family privacy
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.family_member_privacy (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  share_subscriptions BOOLEAN NOT NULL DEFAULT TRUE,
  share_usage BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.family_member_privacy ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read own family privacy" ON public.family_member_privacy;
CREATE POLICY "Users can read own family privacy" ON public.family_member_privacy
  FOR SELECT USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 9. Data retention (GDPR: keep only what the features need)
--    * daily usage: 400 days (13 months of trends + year-over-year month)
--    * idempotency keys: 14 days (retries happen within minutes)
--    * notification log: 400 days
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_expired_intelligence_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usage INTEGER;
  v_events INTEGER;
  v_log INTEGER;
BEGIN
  DELETE FROM public.subscription_usage_daily WHERE usage_date < (current_date - INTERVAL '400 days');
  GET DIAGNOSTICS v_usage = ROW_COUNT;
  DELETE FROM public.usage_sync_events WHERE received_at < now() - INTERVAL '14 days';
  GET DIAGNOSTICS v_events = ROW_COUNT;
  DELETE FROM public.notification_log WHERE sent_at < now() - INTERVAL '400 days';
  GET DIAGNOSTICS v_log = ROW_COUNT;
  RETURN jsonb_build_object('usage_rows', v_usage, 'sync_events', v_events, 'notification_log', v_log);
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_intelligence_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_intelligence_data() TO service_role;

COMMENT ON TABLE public.subscription_usage_daily IS 'Per-day usage per subscription and user. Active = foreground with recent input or media playing.';
COMMENT ON TABLE public.subscription_history IS 'Automatic audit trail of subscription changes (trigger: subscriptions_record_history).';
