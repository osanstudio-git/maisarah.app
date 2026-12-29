-- READ ONLY. Changes nothing. Darb Al Talaq: both DSR lines and their works in one result.

select 'DSR LINE' as kind,
       d.id::text as id, d.date::text as date, d.service_name as title,
       d.amount, d.gov_fee, d.profit, d.status::text as status,
       d.paid_amount, d.total_agreed_amount, d.remaining_balance,
       d.payment_date::text as payment_date, d.service_id::text as work_id,
       d.employee_name, d.verified_by_accountant::text as verified
from dsr_entries d
where d.company_name ilike '%darb al talaq%'

union all

select 'WORK' as kind,
       s.id::text, s.created_at::date::text, s.title,
       s.charge_amount, null, null, s.status::text,
       null, null, null,
       null, null,
       null, null
from services s
join clients c on c.id = s.client_id
where c.company_name ilike '%darb al talaq%'

order by kind, date;
