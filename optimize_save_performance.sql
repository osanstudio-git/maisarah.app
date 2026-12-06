-- =========================================================================
-- Save/read performance for clients, services, crm_leads (idempotent, safe to re-run).
-- Run in Supabase Dashboard -> SQL Editor. Changes no data and no policy logic.
-- =========================================================================

-- 1) has_any_role() is called by RLS policies on clients / services / crm_leads.
--    It only reads the caller's profile row, so it is STABLE (same answer within one
--    statement). Marking it STABLE lets Postgres avoid treating it as volatile, which
--    otherwise blocks planner optimizations and re-runs it more than necessary.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'has_any_role'
  ) THEN
    ALTER FUNCTION public.has_any_role(text[]) STABLE;
  END IF;
END $$;

-- 2) profiles is looked up by primary key inside every policy check; make sure the
--    lookup columns used by the app are indexed.
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- 3) Frequent filters used by the portals.
CREATE INDEX IF NOT EXISTS idx_clients_is_archived_created ON public.clients(is_archived, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_services_client_id ON public.services(client_id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_created_at ON public.crm_leads(created_at DESC);

-- 4) Refresh planner statistics.
ANALYZE public.clients;
ANALYZE public.services;
ANALYZE public.crm_leads;
ANALYZE public.profiles;
