-- Shows which table quotations.lead_id is linked to. Only reads, changes nothing.
-- Run in Supabase -> SQL Editor and send me the result.
select conname as link_name,
       confrelid::regclass as points_to_table,
       pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.quotations'::regclass and contype = 'f';
