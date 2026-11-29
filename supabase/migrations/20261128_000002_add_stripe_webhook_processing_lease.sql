ALTER TABLE public.stripe_webhook_events
  ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.claim_stripe_webhook_event(
  p_event_id TEXT,
  p_event_type TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.stripe_webhook_events (event_id, type, status, processing_started_at)
  VALUES (p_event_id, p_event_type, 'processing', clock_timestamp())
  ON CONFLICT (event_id) DO NOTHING;

  IF FOUND THEN
    RETURN TRUE;
  END IF;

  UPDATE public.stripe_webhook_events
  SET type = p_event_type,
      status = 'processing',
      processing_started_at = clock_timestamp(),
      processed_at = NULL,
      error = NULL
  WHERE event_id = p_event_id
    AND (
      status = 'failed'
      OR (
        status = 'processing'
        AND processing_started_at < clock_timestamp() - INTERVAL '5 minutes'
      )
    );

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_stripe_webhook_event(TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stripe_webhook_event(TEXT, TEXT)
  TO service_role;
