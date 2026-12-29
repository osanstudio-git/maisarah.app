-- READ ONLY. Changes nothing. The two ASAS SERVICE SAFA rows (CR 1685790, 3 Nov, OMR 30) side by side:
-- every column where the two rows differ. If only id / created_at differ, it is the same payment saved twice.

with a as (select to_jsonb(d) as j from dsr_entries d where d.id = 'a79e3553-090a-4a1a-a2bb-33f56bfe354f'),
     b as (select to_jsonb(d) as j from dsr_entries d where d.id = '8bbb841c-ad27-4e3b-a8d6-5d4356115d46')
select k.key as column_name, a.j -> k.key as row_a79e3553, b.j -> k.key as row_8bbb841c
from a, b, jsonb_object_keys(a.j) as k(key)
where (a.j -> k.key) is distinct from (b.j -> k.key)
order by 1;
