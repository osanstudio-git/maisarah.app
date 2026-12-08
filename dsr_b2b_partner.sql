-- Adds the B2B partner (who referred the work and pays) to DSR entries.
-- Safe to re-run. Changes no existing data.
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS b2b_partner_id TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS b2b_partner_name TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS partner_contact TEXT;
CREATE INDEX IF NOT EXISTS idx_dsr_entries_b2b_partner ON public.dsr_entries(b2b_partner_id);
