-- =============================================================
-- Maisarah: remove the invented "Civil ID Card" entries
-- Run once in the Supabase SQL Editor. Safe to run again.
--
-- The HR Employees page used to give every new employee a
-- "Civil ID Card" expiring on 31 Dec 2028, with no file.
-- This removes only entries matching all of that. Real documents,
-- and any entry that has a file, are kept.
-- The result lists the employees it was removed from.
-- =============================================================

with fake as (
  select '{"name": "Civil ID Card", "type": "civil_id", "expiry": "2028-12-31"}'::jsonb as entry
),
cleaned as (
  update public.hr_employees h
     set documents = (
       select coalesce(jsonb_agg(t.d order by t.n), '[]'::jsonb)
         from jsonb_array_elements(h.documents) with ordinality as t(d, n)
        where not (t.d @> fake.entry and coalesce(t.d ->> 'url', '') = ''))
    from fake
   where jsonb_typeof(h.documents) = 'array'
     and exists (
       select 1 from jsonb_array_elements(h.documents) as e(d)
        where e.d @> fake.entry and coalesce(e.d ->> 'url', '') = '')
  returning h.full_name
)
select full_name as removed_from from cleaned order by full_name;
