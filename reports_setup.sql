-- ============================================================
-- Reports setup: run once in the Supabase SQL Editor.
-- It is safe to run again. It does not delete saved reports.
--   1. Creates the monthly report table if it is missing
--   2. Lets only the manager read and change the reports
-- ============================================================

begin;

create table if not exists public.monthly_performance_reports (
  id text primary key,
  month integer not null,               -- 0 = January
  year integer not null,
  reference_number text not null,
  report_date date not null default current_date,
  manager_name text not null,
  department_scope text not null default 'All departments',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'archived')),
  report_data jsonb not null,
  created_by uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint unique_monthly_report unique (month, year)
);

-- Main role or an extra portal
create or replace function public.has_portal(wanted text[])
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role::text = any(wanted)
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| wanted)
  );
$$;

-- Remove every older rule on this table, then add the new one
do $$
declare r record;
begin
  for r in select policyname from pg_policies
           where schemaname = 'public' and tablename = 'monthly_performance_reports'
  loop
    execute format('drop policy %I on public.monthly_performance_reports', r.policyname);
  end loop;
end $$;

alter table public.monthly_performance_reports enable row level security;

create policy "reports for the manager" on public.monthly_performance_reports for all to authenticated
  using (public.has_portal(array['manager'])) with check (public.has_portal(array['manager']));

notify pgrst, 'reload schema';

commit;
