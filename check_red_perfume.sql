-- READ ONLY. Changes nothing. The two "Red Perfume" clients and everything attached to each.

with c as (
  select id, company_name, cr_number, created_at, portal_user_id
  from clients
  where company_name ilike '%red perfume%'
)
select c.company_name, coalesce(c.cr_number, '-') as cr, c.created_at::date as created,
       c.id,
       (c.portal_user_id is not null)                                          as has_portal_login,
       (select count(*) from dsr_entries d where d.client_id = c.id)            as dsr_lines,
       (select count(*) from services s where s.client_id = c.id)               as works,
       (select count(*) from client_jobs j where j.client_id = c.id)            as jobs,
       (select count(*) from quotations q where q.client_id = c.id)             as quotations,
       (select count(*) from crm_leads l where l.converted_client_id = c.id)    as leads
from c
order by c.created_at;

