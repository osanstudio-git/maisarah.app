-- READ ONLY. Changes nothing. Which table clients.lead_id must point to, and what the saved values point to.
select conname as rule_name, pg_get_constraintdef(oid) as rule
from pg_constraint
where conname = 'clients_lead_id_fkey';

select
  count(*) filter (where c.lead_id is not null)                                              as clients_with_lead_id,
  count(*) filter (where exists (select 1 from crm_leads l where l.id = c.lead_id))           as point_to_crm_leads,
  count(*) filter (where exists (select 1 from leads l where l.id = c.lead_id))               as point_to_old_leads
from clients c;
