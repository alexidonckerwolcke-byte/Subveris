-- Columns the extension usage sync writes but no earlier migration created.
-- Without them Postgres refused the whole usage update, so counted uses were lost.
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS is_zero_usage_flag BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS billing_cycle TEXT,
  -- Text, not a date: it holds whatever renewal date a provider page showed.
  ADD COLUMN IF NOT EXISTS next_renewal_date TEXT;
