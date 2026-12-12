-- Affiliate program v2
--  * Creators earn a share of every payment (Premium and Family) for a
--    commission period after the customer's first eligible payment, instead
--    of only the first Premium payment.
--  * Referred customers get a discount on their first payment.
--  * A referral can come from a link (needs referral-cookie consent) or from
--    a creator code typed at checkout (no cookie needed).

ALTER TABLE public.affiliate_program_settings
  ADD COLUMN IF NOT EXISTS commission_months INTEGER NOT NULL DEFAULT 12
    CHECK (commission_months BETWEEN 1 AND 36),
  ADD COLUMN IF NOT EXISTS customer_discount_percent INTEGER NOT NULL DEFAULT 20
    CHECK (customer_discount_percent BETWEEN 0 AND 90);

-- Move the old default (20% of the first payment) to the new default (30%).
-- A rate an administrator already changed is kept.
UPDATE public.affiliate_program_settings
SET commission_rate_bps = 3000, updated_at = NOW()
WHERE id = TRUE AND commission_rate_bps = 2000;

ALTER TABLE public.affiliate_program_settings
  ALTER COLUMN commission_rate_bps SET DEFAULT 3000;

ALTER TABLE public.affiliates
  ADD COLUMN IF NOT EXISTS commission_months_override INTEGER
    CHECK (commission_months_override IS NULL OR commission_months_override BETWEEN 1 AND 36);

ALTER TABLE public.affiliate_attributions
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'link'
    CHECK (source IN ('link', 'code')),
  ADD COLUMN IF NOT EXISTS commission_until TIMESTAMPTZ;

ALTER TABLE public.affiliate_commissions
  ALTER COLUMN eligibility_reason SET DEFAULT 'first_payment_within_attribution_window';

CREATE OR REPLACE FUNCTION public.affiliate_record_successful_payment(
  p_user_id UUID,
  p_invoice_id TEXT,
  p_subscription_id TEXT,
  p_charge_id TEXT,
  p_payment_intent_id TEXT,
  p_plan_type TEXT,
  p_amount_paid_cents BIGINT,
  p_currency TEXT,
  p_paid_at TIMESTAMPTZ
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attribution public.affiliate_attributions%ROWTYPE;
  v_rate_bps INTEGER;
  v_months INTEGER;
  v_commission_cents BIGINT;
  v_commission_id UUID;
  v_eligibility_reason TEXT;
  v_is_first BOOLEAN;
BEGIN
  IF p_user_id IS NULL OR p_invoice_id IS NULL OR p_amount_paid_cents IS NULL
    OR p_amount_paid_cents <= 0 OR p_plan_type IS NULL
    OR p_plan_type NOT IN ('premium', 'family') OR p_currency IS NULL
    OR p_currency !~ '^[a-z]{3}$' OR p_paid_at IS NULL THEN
    RETURN jsonb_build_object('created', FALSE, 'reason', 'ineligible_payment');
  END IF;

  SELECT * INTO v_attribution
  FROM public.affiliate_attributions
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('created', FALSE, 'reason', 'no_attribution');
  END IF;

  IF v_attribution.first_paid_invoice_id = p_invoice_id
    OR EXISTS (SELECT 1 FROM public.affiliate_commissions WHERE stripe_invoice_id = p_invoice_id) THEN
    RETURN jsonb_build_object('created', FALSE, 'reason', 'invoice_already_recorded');
  END IF;

  SELECT COALESCE(a.commission_rate_bps_override, s.commission_rate_bps),
         COALESCE(a.commission_months_override, s.commission_months)
  INTO v_rate_bps, v_months
  FROM public.affiliates a
  CROSS JOIN public.affiliate_program_settings s
  WHERE a.id = v_attribution.affiliate_id AND s.id = TRUE;

  v_is_first := v_attribution.first_paid_invoice_id IS NULL;

  IF v_is_first THEN
    v_eligibility_reason := CASE
      WHEN p_paid_at < v_attribution.clicked_at THEN 'payment_predates_referral'
      WHEN p_paid_at > v_attribution.expires_at THEN 'attribution_window_expired'
      WHEN NOT EXISTS (
        SELECT 1 FROM public.affiliates
        WHERE id = v_attribution.affiliate_id AND status = 'approved'
      ) THEN 'affiliate_not_approved_at_payment'
      ELSE NULL
    END;

    UPDATE public.affiliate_attributions
    SET first_paid_at = p_paid_at,
        first_paid_invoice_id = p_invoice_id,
        first_paid_plan_type = p_plan_type,
        first_paid_amount_minor = p_amount_paid_cents,
        first_paid_currency = lower(p_currency),
        first_paid_eligibility_reason = COALESCE(v_eligibility_reason, 'eligible_first_payment'),
        commission_until = CASE
          WHEN v_eligibility_reason IS NULL THEN p_paid_at + make_interval(months => v_months)
          ELSE NULL
        END,
        updated_at = NOW()
    WHERE id = v_attribution.id;

    IF v_eligibility_reason IS NOT NULL THEN
      RETURN jsonb_build_object('created', FALSE, 'reason', v_eligibility_reason);
    END IF;
  ELSE
    v_eligibility_reason := CASE
      WHEN v_attribution.commission_until IS NULL THEN 'first_payment_not_eligible'
      WHEN p_paid_at > v_attribution.commission_until THEN 'commission_period_ended'
      WHEN NOT EXISTS (
        SELECT 1 FROM public.affiliates
        WHERE id = v_attribution.affiliate_id AND status = 'approved'
      ) THEN 'affiliate_not_approved_at_payment'
      ELSE NULL
    END;
    IF v_eligibility_reason IS NOT NULL THEN
      RETURN jsonb_build_object('created', FALSE, 'reason', v_eligibility_reason);
    END IF;
  END IF;

  v_commission_cents := floor((p_amount_paid_cents::NUMERIC * v_rate_bps + 5000) / 10000)::BIGINT;
  IF v_commission_cents <= 0 THEN
    RETURN jsonb_build_object('created', FALSE, 'reason', 'commission_rounds_to_zero');
  END IF;

  INSERT INTO public.affiliate_commissions (
    affiliate_id, attribution_id, referred_user_id, stripe_invoice_id,
    stripe_subscription_id, stripe_charge_id, stripe_payment_intent_id,
    amount_paid_cents, currency, commission_rate_bps, commission_amount_cents, commission_basis, eligibility_reason
  ) VALUES (
    v_attribution.affiliate_id, v_attribution.id, p_user_id, p_invoice_id,
    p_subscription_id, p_charge_id, p_payment_intent_id,
    p_amount_paid_cents, lower(p_currency), v_rate_bps, v_commission_cents,
    'amount_paid_after_discounts_including_tax',
    CASE WHEN v_is_first THEN 'first_payment_within_attribution_window' ELSE 'payment_within_commission_period' END
  )
  ON CONFLICT (stripe_invoice_id) DO NOTHING
  RETURNING id INTO v_commission_id;

  RETURN jsonb_build_object(
    'created', v_commission_id IS NOT NULL,
    'commission_id', v_commission_id,
    'first_payment', v_is_first
  );
END;
$$;

DROP FUNCTION IF EXISTS public.affiliate_admin_update_settings(INTEGER, INTEGER, BIGINT, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.affiliate_admin_update_settings(
  p_rate_bps INTEGER,
  p_window_days INTEGER,
  p_minimum_payout_cents BIGINT,
  p_commission_months INTEGER,
  p_customer_discount_percent INTEGER,
  p_admin_user_id UUID,
  p_reason TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.affiliate_program_settings%ROWTYPE;
BEGIN
  IF p_rate_bps IS NULL OR p_rate_bps NOT BETWEEN 1 AND 10000
    OR p_window_days IS NULL OR p_window_days NOT BETWEEN 1 AND 365
    OR p_minimum_payout_cents IS NULL OR p_minimum_payout_cents < 0
    OR p_commission_months IS NULL OR p_commission_months NOT BETWEEN 1 AND 36
    OR p_customer_discount_percent IS NULL OR p_customer_discount_percent NOT BETWEEN 0 AND 90
    OR length(trim(coalesce(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Invalid affiliate program settings';
  END IF;
  IF EXISTS (SELECT 1 FROM public.affiliates WHERE user_id = p_admin_user_id) THEN
    RAISE EXCEPTION 'Affiliates cannot administer commission settings';
  END IF;

  SELECT * INTO v_before FROM public.affiliate_program_settings WHERE id = TRUE FOR UPDATE;
  UPDATE public.affiliate_program_settings
  SET commission_rate_bps = p_rate_bps,
      attribution_window_days = p_window_days,
      minimum_payout_cents = p_minimum_payout_cents,
      commission_months = p_commission_months,
      customer_discount_percent = p_customer_discount_percent,
      updated_by = p_admin_user_id,
      updated_at = NOW()
  WHERE id = TRUE;

  INSERT INTO public.affiliate_admin_audit_logs (
    admin_user_id, action, entity_type, reason, before_data, after_data
  ) VALUES (
    p_admin_user_id, 'program_settings_updated', 'program_settings', trim(p_reason),
    jsonb_build_object(
      'commission_rate_bps', v_before.commission_rate_bps,
      'attribution_window_days', v_before.attribution_window_days,
      'minimum_payout_cents', v_before.minimum_payout_cents,
      'commission_months', v_before.commission_months,
      'customer_discount_percent', v_before.customer_discount_percent
    ),
    jsonb_build_object(
      'commission_rate_bps', p_rate_bps,
      'attribution_window_days', p_window_days,
      'minimum_payout_cents', p_minimum_payout_cents,
      'commission_months', p_commission_months,
      'customer_discount_percent', p_customer_discount_percent
    )
  );
END;
$$;

DROP FUNCTION IF EXISTS public.affiliate_admin_update_creator_settings(UUID, INTEGER, INTEGER, BIGINT, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.affiliate_admin_update_creator_settings(
  p_affiliate_id UUID,
  p_rate_bps INTEGER,
  p_window_days INTEGER,
  p_minimum_payout_cents BIGINT,
  p_commission_months INTEGER,
  p_admin_user_id UUID,
  p_reason TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.affiliates%ROWTYPE;
BEGIN
  IF (p_rate_bps IS NOT NULL AND p_rate_bps NOT BETWEEN 1 AND 10000)
    OR (p_window_days IS NOT NULL AND p_window_days NOT BETWEEN 1 AND 365)
    OR (p_minimum_payout_cents IS NOT NULL AND p_minimum_payout_cents < 0)
    OR (p_commission_months IS NOT NULL AND p_commission_months NOT BETWEEN 1 AND 36)
    OR length(trim(coalesce(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Invalid creator settings';
  END IF;
  IF EXISTS (SELECT 1 FROM public.affiliates WHERE user_id = p_admin_user_id) THEN
    RAISE EXCEPTION 'Affiliates cannot administer creator settings';
  END IF;

  SELECT * INTO v_before FROM public.affiliates WHERE id = p_affiliate_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Affiliate not found';
  END IF;

  UPDATE public.affiliates
  SET commission_rate_bps_override = p_rate_bps,
      attribution_window_days_override = p_window_days,
      minimum_payout_cents_override = p_minimum_payout_cents,
      commission_months_override = p_commission_months,
      updated_at = NOW()
  WHERE id = p_affiliate_id;

  INSERT INTO public.affiliate_admin_audit_logs (
    admin_user_id, action, entity_type, entity_id, reason, before_data, after_data
  ) VALUES (
    p_admin_user_id, 'creator_settings_updated', 'affiliate', p_affiliate_id, trim(p_reason),
    jsonb_build_object(
      'commission_rate_bps_override', v_before.commission_rate_bps_override,
      'attribution_window_days_override', v_before.attribution_window_days_override,
      'minimum_payout_cents_override', v_before.minimum_payout_cents_override,
      'commission_months_override', v_before.commission_months_override
    ),
    jsonb_build_object(
      'commission_rate_bps_override', p_rate_bps,
      'attribution_window_days_override', p_window_days,
      'minimum_payout_cents_override', p_minimum_payout_cents,
      'commission_months_override', p_commission_months
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.affiliate_dashboard_stats(p_affiliate_id UUID)
RETURNS JSONB
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'total_clicks', (SELECT count(*) FROM public.affiliate_clicks WHERE affiliate_id = p_affiliate_id),
    'registrations', (SELECT count(*) FROM public.affiliate_attributions WHERE affiliate_id = p_affiliate_id AND user_id IS NOT NULL AND clicked_at >= NOW() - INTERVAL '24 months'),
    'code_registrations', (SELECT count(*) FROM public.affiliate_attributions WHERE affiliate_id = p_affiliate_id AND source = 'code' AND clicked_at >= NOW() - INTERVAL '24 months'),
    'paying_customers', (SELECT count(*) FROM public.affiliate_attributions WHERE affiliate_id = p_affiliate_id AND first_paid_at IS NOT NULL AND clicked_at >= NOW() - INTERVAL '24 months'),
    'earning_customers', (SELECT count(*) FROM public.affiliate_attributions WHERE affiliate_id = p_affiliate_id AND commission_until > NOW()),
    'eligible_payments', (SELECT count(*) FROM public.affiliate_commissions WHERE affiliate_id = p_affiliate_id),
    'commissions_earned_by_currency', (
      SELECT coalesce(jsonb_object_agg(currency, total_cents), '{}'::JSONB)
      FROM (
        SELECT currency, sum(commission_amount_cents) AS total_cents
        FROM public.affiliate_commissions
        WHERE affiliate_id = p_affiliate_id AND status <> 'reversed'
        GROUP BY currency
      ) AS totals
    ),
    'commissions_pending_by_currency', (
      SELECT coalesce(jsonb_object_agg(currency, total_cents), '{}'::JSONB)
      FROM (
        SELECT currency, sum(commission_amount_cents) AS total_cents
        FROM public.affiliate_commissions
        WHERE affiliate_id = p_affiliate_id AND status IN ('pending_review', 'held')
        GROUP BY currency
      ) AS totals
    ),
    'commissions_approved_by_currency', (
      SELECT coalesce(jsonb_object_agg(currency, total_cents), '{}'::JSONB)
      FROM (
        SELECT currency, sum(commission_amount_cents) AS total_cents
        FROM public.affiliate_commissions
        WHERE affiliate_id = p_affiliate_id AND status = 'approved'
        GROUP BY currency
      ) AS totals
    ),
    'commissions_paid_by_currency', (
      SELECT coalesce(jsonb_object_agg(currency, total_cents), '{}'::JSONB)
      FROM (
        SELECT currency, sum(amount_cents) AS total_cents
        FROM public.affiliate_payouts
        WHERE affiliate_id = p_affiliate_id
        GROUP BY currency
      ) AS totals
    )
  );
$$;

REVOKE ALL ON FUNCTION public.affiliate_record_successful_payment(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.affiliate_admin_update_settings(INTEGER, INTEGER, BIGINT, INTEGER, INTEGER, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.affiliate_admin_update_creator_settings(UUID, INTEGER, INTEGER, BIGINT, INTEGER, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.affiliate_dashboard_stats(UUID) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.affiliate_record_successful_payment(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.affiliate_admin_update_settings(INTEGER, INTEGER, BIGINT, INTEGER, INTEGER, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.affiliate_admin_update_creator_settings(UUID, INTEGER, INTEGER, BIGINT, INTEGER, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.affiliate_dashboard_stats(UUID) TO service_role;
