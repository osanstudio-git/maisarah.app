-- Lets a work remember which quotation it came from.
-- Run once in Supabase -> SQL Editor (after fix_quotation_lead_link.sql). Safe to run again.

alter table public.services
  add column if not exists quotation_id uuid references public.quotations(id) on delete set null;

notify pgrst, 'reload schema';
