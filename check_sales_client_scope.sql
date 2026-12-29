-- Read only. Why a sales person's "Open client" says "not found".
-- A sales login sees a client only when one of these is true:
--   A) the client's supervisor (assigned_employee_id) is them
--   B) they assigned a work of that client
--   C) a lead ASSIGNED to them (assigned_to) was converted to that client
-- The Converted list also shows leads where they are only the "owner" by name, so the two can differ.
select l.contact_name,
       coalesce(to_jsonb(c) ->> 'company_name', to_jsonb(c) ->> 'name')            as client,
       ap.full_name                                                                  as lead_assigned_to,
       substring(l.notes from '"owner":"([^"]*)"')                                   as lead_owner_name,
       sp.full_name                                                                  as client_supervisor,
       (select string_agg(distinct coalesce(bp.full_name, '?'), ', ')
          from public.services s left join public.profiles bp on bp.id = s.assigned_by
         where s.client_id = c.id)                                                   as works_assigned_by
from public.crm_leads l
join public.clients c on c.id = l.converted_client_id
left join public.profiles ap on ap.id = l.assigned_to
left join public.profiles sp on sp.id::text = to_jsonb(c) ->> 'assigned_employee_id'
where l.converted_at >= date '2026-12-15'
order by l.converted_at desc;
