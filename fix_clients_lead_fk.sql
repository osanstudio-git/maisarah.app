-- clients.lead_id: point the rule at crm_leads (the table sales and CRM use now), not the old leads table.
-- No client has a lead_id saved yet (checked: 0), so nothing is lost. Safe to run again.

begin;

alter table public.clients drop constraint if exists clients_lead_id_fkey;
alter table public.clients
  add constraint clients_lead_id_fkey foreign key (lead_id) references public.crm_leads(id) on delete set null;

commit;

-- Result: the rule now
select conname as rule_name, pg_get_constraintdef(oid) as rule
from pg_constraint
where conname = 'clients_lead_id_fkey';
