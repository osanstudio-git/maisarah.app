-- quotations.lead_id pointed to an old "leads" table, but the app's leads live in crm_leads.
-- Any quotation made for a CRM lead was refused (error quotations_lead_id_fkey).
-- This points the link at crm_leads. Run once in Supabase -> SQL Editor. Safe to run again.

alter table public.quotations drop constraint if exists quotations_lead_id_fkey;

-- NOT VALID: new quotations are checked, old rows are left as they are (they may name old leads)
alter table public.quotations
  add constraint quotations_lead_id_fkey
  foreign key (lead_id) references public.crm_leads(id) on delete set null
  not valid;

notify pgrst, 'reload schema';
