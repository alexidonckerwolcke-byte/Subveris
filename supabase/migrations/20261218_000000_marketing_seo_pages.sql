-- Marketing: new SEO pages (written by AI, published by a GitHub workflow after
-- the type check, tests and build pass) and the weekly AI visibility check.
-- Same rule as before: only the API (service role) reads or writes the marketing tables.

-- One row per page the SEO agent wrote. 'ready' means it was handed to the
-- publish workflow; the workflow reports 'published' or 'failed'. An admin can
-- take a page down: 'remove_requested' until the workflow removed the file.
CREATE TABLE IF NOT EXISTS public.marketing_seo_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  path TEXT NOT NULL CHECK (char_length(path) <= 70 AND path ~ '^/cancel-[a-z0-9]+(-[a-z0-9]+)*$'),
  topic TEXT NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 80),
  source TEXT CHECK (source IS NULL OR char_length(source) <= 30),
  status TEXT NOT NULL CHECK (status IN ('ready', 'published', 'failed', 'remove_requested', 'removed')),
  guide JSONB,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  commit_sha TEXT CHECK (commit_sha IS NULL OR commit_sha ~ '^[0-9a-f]{7,40}$'),
  published_at TIMESTAMPTZ,
  removed_at TIMESTAMPTZ,
  remove_requested_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- A path can be live (or on its way) only once.
CREATE UNIQUE INDEX IF NOT EXISTS marketing_seo_pages_live_path_key
  ON public.marketing_seo_pages (path) WHERE status IN ('ready', 'published', 'remove_requested');
CREATE INDEX IF NOT EXISTS marketing_seo_pages_created_idx ON public.marketing_seo_pages (created_at DESC);

ALTER TABLE public.marketing_seo_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_seo_pages FROM anon, authenticated;

-- One row per question of the weekly AI visibility check: did Google's AI
-- answer (Gemini with Google Search) name Subveris or cite subveris.com?
CREATE TABLE IF NOT EXISTS public.marketing_ai_visibility (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_on DATE NOT NULL,
  question TEXT NOT NULL CHECK (char_length(question) BETWEEN 1 AND 200),
  status TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
  mentioned BOOLEAN NOT NULL DEFAULT false,
  cited BOOLEAN NOT NULL DEFAULT false,
  cited_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  other_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT CHECK (error IS NULL OR char_length(error) <= 500),
  model TEXT CHECK (model IS NULL OR char_length(model) <= 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_ai_visibility_created_idx ON public.marketing_ai_visibility (created_at DESC);

ALTER TABLE public.marketing_ai_visibility ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_ai_visibility FROM anon, authenticated;
