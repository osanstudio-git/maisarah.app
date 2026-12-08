-- Limits B2B partners to logged-in staff.
-- Before this, anyone (even without logging in) could read, change or delete them.
-- Safe to re-run. Changes no partner data.

ALTER TABLE public.b2b_partners ENABLE ROW LEVEL SECURITY;

-- Remove every existing rule on this table, whatever it is called
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'b2b_partners'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.b2b_partners', p.policyname);
  END LOOP;
END $$;

CREATE POLICY "Staff manage b2b_partners"
  ON public.b2b_partners
  FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = auth.uid() AND pr.role::text <> 'client'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = auth.uid() AND pr.role::text <> 'client'));

-- Check: should show one rule, for {authenticated} only
SELECT policyname, roles, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'b2b_partners';
