-- Manager Dashboard setup. Run once in Supabase > SQL Editor. Safe to run again.
--
-- 1. Saves the date a work was completed, whichever screen marks it.
-- 2. Turns on live updates for the tables the dashboard shows.
--
-- Works completed before running this keep an empty date (no dates are guessed).

ALTER TABLE public.services ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.set_service_completed_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'completed' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed' THEN
      NEW.completed_at := COALESCE(NEW.completed_at, now());
    END IF;
  ELSE
    -- Reopened work is no longer completed
    NEW.completed_at := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_service_completed_at ON public.services;
CREATE TRIGGER trg_service_completed_at
BEFORE INSERT OR UPDATE ON public.services
FOR EACH ROW EXECUTE FUNCTION public.set_service_completed_at();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['dsr_entries', 'services', 'clients', 'profiles',
                           'hr_leave_requests', 'hr_requests', 'hr_contracts', 'quotations']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
