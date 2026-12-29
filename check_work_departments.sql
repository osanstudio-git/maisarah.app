-- READ ONLY. Changes nothing.
-- Which department names are saved on works. The app's department pages use these 6:
-- tax_vat, income_tax, bookkeeping, audit, consultancy, liquidation.
-- Any other name (tax, accounting, advisory, corporate, empty ...) = that work may not show on a department page.

select coalesce(nullif(s.department_id, ''), '(empty)') as department_saved,
       case when s.department_id in ('tax_vat', 'income_tax', 'bookkeeping', 'audit', 'consultancy', 'liquidation')
            then 'OK' else 'WRONG NAME' end as check_result,
       count(*) as works,
       count(*) filter (where s.status::text <> 'cancelled') as not_cancelled,
       string_agg(distinct s.title, ' || ') filter (where s.department_id is null
            or s.department_id not in ('tax_vat', 'income_tax', 'bookkeeping', 'audit', 'consultancy', 'liquidation')) as example_titles
from services s
group by 1, 2
order by check_result desc, works desc;

