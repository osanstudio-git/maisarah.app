-- READ ONLY. Changes nothing. Run in Supabase SQL Editor and paste the 3 results.

-- 1) Clients that look like the same company twice (same name ignoring case, spaces, dots, LLC/SPC/Trading)
with c as (
  select id, company_name, cr_number, created_at,
         trim(regexp_replace(
           regexp_replace(lower(coalesce(company_name,'')), '[^a-z0-9\u0600-\u06ff ]', ' ', 'g'),
           '\m(llc|l l c|spc|co|company|trading|est|establishment|group|the|and|oman)\M', ' ', 'g')) as core
  from clients
)
select 'DUPLICATE CLIENT' as check_name, k as same_name, count(*) as how_many,
       string_agg(company_name || ' | CR ' || coalesce(cr_number,'-') || ' | ' || to_char(created_at,'YYYY-MM-DD'), '  ||  ' order by created_at) as rows
from (select *, regexp_replace(core, '\s+', ' ', 'g') as k from c) x
where k <> ''
group by k
having count(*) > 1
order by how_many desc;

-- 2) Same client with the same work more than once (not cancelled)
select 'DUPLICATE WORK' as check_name, cl.company_name, min(s.title) as title, count(*) as how_many,
       string_agg(s.status::text || ' | ' || to_char(s.created_at,'YYYY-MM-DD') || ' | ' || coalesce(s.description,''), '  ||  ' order by s.created_at) as rows
from services s
join clients cl on cl.id = s.client_id
where coalesce(s.status::text,'') <> 'cancelled'
group by cl.company_name, s.client_id, lower(trim(regexp_replace(s.title, '\s+[—–-]\s+.*$', '')))
having count(*) > 1
order by cl.company_name;

-- 3) Part-paid DSR lines that still show a balance, where a later line for the same client + service exists
--    (second payment saved as a new line, but the first line still says "balance due")
select 'OLD BALANCE STILL OPEN' as check_name,
       a.company_name, a.service_name,
       a.date as first_date, a.amount as first_paid, a.total_agreed_amount as agreed, a.remaining_balance as still_shown_due,
       b.date as later_date, b.amount as later_paid, b.status as later_status,
       (a.service_id is not null and a.service_id = b.service_id) as same_work_linked
from dsr_entries a
join dsr_entries b
  on b.id <> a.id
 and lower(trim(b.service_name)) = lower(trim(a.service_name))
 and (b.client_id = a.client_id
      or (a.client_id is null and lower(trim(b.company_name)) = lower(trim(a.company_name))))
 and b.date >= a.date
where a.status::text = 'Partial'
  and coalesce(a.remaining_balance,0) > 0
order by a.company_name, a.date;
