-- =========================================================================
-- finance_settings: small key/value store for finance configuration
-- (first use: the opening bank balance that the Cash Flow Analysis page starts from).
-- Idempotent. Run in Supabase Dashboard -> SQL Editor.
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.finance_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.finance_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Finance staff read finance_settings" ON public.finance_settings;
DROP POLICY IF EXISTS "Finance staff write finance_settings" ON public.finance_settings;

-- Anyone signed in as staff who can open the finance pages may read it.
CREATE POLICY "Finance staff read finance_settings"
ON public.finance_settings FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role::text IN ('manager', 'accountant')
  )
);

-- Only managers and accountants may change it.
CREATE POLICY "Finance staff write finance_settings"
ON public.finance_settings FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role::text IN ('manager', 'accountant')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role::text IN ('manager', 'accountant')
  )
);
