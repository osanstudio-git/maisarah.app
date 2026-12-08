-- Services added by staff from the service picker, shared with everyone.
-- Safe to re-run.
CREATE TABLE IF NOT EXISTS public.custom_services (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  department_id TEXT NOT NULL,
  created_by    UUID DEFAULT auth.uid(),
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_services_name_unique ON public.custom_services (lower(name));

ALTER TABLE public.custom_services ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Signed-in users read services" ON public.custom_services;
CREATE POLICY "Signed-in users read services" ON public.custom_services
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Staff add services" ON public.custom_services;
CREATE POLICY "Staff add services" ON public.custom_services
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text <> 'client'));

-- Only a manager can remove one (for mistakes)
DROP POLICY IF EXISTS "Manager removes services" ON public.custom_services;
CREATE POLICY "Manager removes services" ON public.custom_services
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text = 'manager'));
