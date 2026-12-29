-- Darb Al Talaq Trading Llc: one completed work (15 Dec 2026) for both payments (13 Dec + 15 Dec).
-- Fee 94.95, received 94.95, fully paid. Safe to run again (no second work is made).

begin;

insert into services (title, description, client_id, employee_id, department_id, status,
                      charge_amount, budget, payment_status, created_at, completed_at)
select 'Income tax 2024 n 2025 filing',
       'Created from the DSR register (2 payments: 13 Dec + 15 Dec)',
       '8c7e83e0-50e4-4343-8f90-52f774652eb8',
       d.employee_id,
       'income_tax',
       'completed',
       94.95, 94.95, 'paid',
       '2026-12-15 09:00:00+04', '2026-12-15 17:00:00+04'
from dsr_entries d
where d.id = 'a434c1de-4f01-40b2-839f-6c5b8d156778'
  and not exists (
    select 1 from services s
    where s.client_id = '8c7e83e0-50e4-4343-8f90-52f774652eb8'
      and lower(s.title) like 'income tax 2024 n 2025 filing%'
      and s.status::text <> 'cancelled');

-- link both payment lines to that work
update dsr_entries
set service_id = (select s.id from services s
                  where s.client_id = '8c7e83e0-50e4-4343-8f90-52f774652eb8'
                    and lower(s.title) like 'income tax 2024 n 2025 filing%'
                    and s.status::text <> 'cancelled'
                  order by s.created_at limit 1)
where id in ('a434c1de-4f01-40b2-839f-6c5b8d156778', '9a2ff6e8-a2da-4a24-8d97-27abaaa3c41a');

commit;

-- Result 1: the work and its 2 payments
select 'WORK' as kind, s.title as what, s.status::text as status, s.charge_amount as amount,
       s.payment_status::text as paid, s.completed_at::date::text as day, null::text as work_id
from services s
where s.client_id = '8c7e83e0-50e4-4343-8f90-52f774652eb8'
union all
select 'PAYMENT', d.service_name, d.status::text, d.amount, null, d.date::text, d.service_id::text
from dsr_entries d
where d.id in ('a434c1de-4f01-40b2-839f-6c5b8d156778', '9a2ff6e8-a2da-4a24-8d97-27abaaa3c41a')
union all
-- Result 2: did this client come from a sales lead? (who can see it in the sales portal)
select 'LEAD', l.company_name || ' / ' || coalesce(l.contact_name, ''), l.status::text, l.estimated_value,
       coalesce((select p.full_name from profiles p where p.id = l.assigned_to), l.assigned_to::text),
       l.created_at::date::text, null
from crm_leads l
where l.converted_client_id = '8c7e83e0-50e4-4343-8f90-52f774652eb8'
   or l.company_name ilike '%darb al talaq%';
