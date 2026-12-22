-- Check only: which services the system shows and uses. Changes nothing.
-- 1. "Our services" page (client portal, Business Club, public /services): table services_catalog
select '1 catalog' as list,
       coalesce(to_jsonb(s) ->> 'display_order', '') as num,
       coalesce(to_jsonb(s) ->> 'name_en', '') as service,
       coalesce(to_jsonb(s) ->> 'category', '') as grp,
       case when coalesce((to_jsonb(s) ->> 'is_active')::boolean, true) then 'shown' else 'hidden' end as info
  from public.services_catalog s
union all
-- 2. Services staff added themselves (besides the built-in department list)
select '2 added by staff', '', c.name, c.department_id, ''
  from public.custom_services c
union all
-- 3. Service names written on DSR lines, and how many lines
select '3 used in DSR', count(*)::text, coalesce(nullif(trim(d.service_name), ''), '(empty)'), '', 'last ' || max(d.date)::text
  from public.dsr_entries d
 group by 3
union all
-- 4. Service names on works (Assign work)
select '4 used in works', count(*)::text, coalesce(nullif(trim(w.title), ''), '(empty)'), '', ''
  from public.services w
 group by 3
order by 1, 2 desc, 3;
