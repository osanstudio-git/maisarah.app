-- Repairs department names saved while the matching bug was live (from 8 December 2026).
-- The bug turned every letter "s" into "_". Run once in the Supabase SQL Editor.
-- It only changes the three damaged values and shows how many rows were repaired.

create temp table if not exists repaired_departments (table_name text, column_name text, rows_fixed bigint);
truncate repaired_departments;

do $$
declare
  c record;
  n bigint;
begin
  for c in
    select col.table_name, col.column_name
    from information_schema.columns col
    join information_schema.tables t
      on t.table_schema = col.table_schema and t.table_name = col.table_name
    where col.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and col.column_name in ('department_id', 'department', 'dept')
      and col.data_type in ('text', 'character varying')
  loop
    execute format(
      'update public.%1$I set %2$I = case %2$I
         when ''con_ultancy'' then ''consultancy''
         when ''bu_ine__advi_ory'' then ''consultancy''
         when ''client__ucce_'' then ''client_success''
       end
       where %2$I in (''con_ultancy'', ''bu_ine__advi_ory'', ''client__ucce_'')',
      c.table_name, c.column_name);
    get diagnostics n = row_count;
    if n > 0 then
      insert into repaired_departments values (c.table_name, c.column_name, n);
    end if;
  end loop;
end $$;

-- An empty result means nothing was damaged.
select * from repaired_departments;
