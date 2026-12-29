-- READ ONLY. Changes nothing. One result; the first column says which check found the line.
--
-- A) UNPAID FROM QUOTE   : unpaid lines made by "Client accepted" (before 0d8c9c7), and whether the
--                          same client + service has another line (then it is likely a duplicate)
-- B) TWO UNPAID          : the same client + service has 2 or more unpaid lines
-- C) UNPAID BUT PAID     : an unpaid line while the same client + service also has a Paid / Partial line
--
-- Same service = the name without its period ("VAT Return — Q1 2026" = "VAT Return").
-- So check the full service name: two VAT quarters can both be unpaid and still be correct.

with l as (
  select d.id, d.date, d.service_name, d.company_name, d.amount, d.status::text as status,
         d.service_id, d.accountant_note, d.verified_by_accountant, d.employee_name,
         coalesce(d.client_id::text, lower(trim(d.company_name))) as who,
         lower(trim(regexp_replace(regexp_replace(coalesce(d.service_name, ''), '\s+[—–-]\s+.*$', ''), '\s*\(.*\)\s*$', ''))) as svc
  from dsr_entries d
),
g as (
  select who, svc,
         count(*) filter (where status = 'Unpaid')                as unpaid_lines,
         count(*) filter (where status in ('Paid', 'Partial'))     as paid_lines,
         count(*)                                                  as all_lines
  from l group by who, svc
)
select x.check_name, l.company_name, l.service_name, l.date, l.amount, l.status,
       (l.service_id is not null) as linked_to_work,
       l.verified_by_accountant as verified, l.employee_name,
       g.unpaid_lines, g.paid_lines, l.accountant_note, l.id as line_id
from l
join g on g.who = l.who and g.svc = l.svc
cross join lateral (
  select 'A) UNPAID FROM QUOTE' as check_name
   where l.status = 'Unpaid' and l.accountant_note ilike 'Accepted from Quote%'
  union all
  select 'B) TWO UNPAID'
   where l.status = 'Unpaid' and g.unpaid_lines > 1
  union all
  select 'C) UNPAID BUT PAID'
   where l.status = 'Unpaid' and g.paid_lines > 0
) x
order by l.company_name, l.svc, x.check_name, l.date;
