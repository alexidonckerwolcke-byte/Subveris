CREATE TABLE IF NOT EXISTS public.subscription_overlap_alert_cooldowns (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  merchant_key TEXT NOT NULL,
  last_alerted_at TIMESTAMPTZ,
  claim_token UUID,
  claim_expires_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, merchant_key)
);

ALTER TABLE public.subscription_overlap_alert_cooldowns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_overlap_alert_cooldowns FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.subscription_overlap_alert_cooldowns TO service_role;

CREATE OR REPLACE FUNCTION public.claim_subscription_overlap_alert(
  p_user_id UUID,
  p_merchant_key TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_claim_token UUID := gen_random_uuid();
  v_claimed_token UUID;
BEGIN
  IF p_user_id IS NULL OR p_merchant_key IS NULL OR length(p_merchant_key) = 0 OR length(p_merchant_key) > 400 THEN
    RAISE EXCEPTION 'Invalid subscription overlap alert claim';
  END IF;

  INSERT INTO public.subscription_overlap_alert_cooldowns (
    user_id,
    merchant_key,
    claim_token,
    claim_expires_at
  )
  VALUES (
    p_user_id,
    p_merchant_key,
    v_claim_token,
    now() + interval '2 minutes'
  )
  ON CONFLICT (user_id, merchant_key) DO UPDATE
  SET
    claim_token = EXCLUDED.claim_token,
    claim_expires_at = EXCLUDED.claim_expires_at
  WHERE
    (
      public.subscription_overlap_alert_cooldowns.last_alerted_at IS NULL
      OR public.subscription_overlap_alert_cooldowns.last_alerted_at <= now() - interval '24 hours'
    )
    AND (
      public.subscription_overlap_alert_cooldowns.claim_expires_at IS NULL
      OR public.subscription_overlap_alert_cooldowns.claim_expires_at < now()
    )
  RETURNING claim_token INTO v_claimed_token;

  RETURN v_claimed_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_subscription_overlap_alert(
  p_claim_token UUID
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  UPDATE public.subscription_overlap_alert_cooldowns
  SET
    last_alerted_at = now(),
    claim_token = NULL,
    claim_expires_at = NULL
  WHERE claim_token = p_claim_token;
$$;

REVOKE ALL ON FUNCTION public.claim_subscription_overlap_alert(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_subscription_overlap_alert(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_subscription_overlap_alert(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_subscription_overlap_alert(UUID) TO service_role;

COMMENT ON TABLE public.subscription_overlap_alert_cooldowns IS
  'Per-user 24-hour cooldown and short-lived send claim for extension subscription-overlap warnings.';
