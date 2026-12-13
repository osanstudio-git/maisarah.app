-- ============================================================
-- Attendance setup: run once in the Supabase SQL Editor.
-- It is safe to run again. It does not delete attendance records.
--   1. Makes sure hr_attendance has the columns the app uses
--   2. Creates the work-hours and holiday tables if missing
--   3. Sets who may see and change them
-- ============================================================

begin;

-- 1. Attendance columns ---------------------------------------
create table if not exists public.hr_attendance (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null,
  work_date date not null default current_date,
  status text default 'Present',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.hr_attendance add column if not exists check_in time;
alter table public.hr_attendance add column if not exists check_out time;
alter table public.hr_attendance add column if not exists break_duration integer default 0;
alter table public.hr_attendance add column if not exists location text;

-- Copy times from the older column names, if they exist
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'hr_attendance' and column_name = 'clock_in') then
    update public.hr_attendance
       set check_in = coalesce(check_in, clock_in),
           check_out = coalesce(check_out, clock_out);
  end if;
end $$;

-- One record per person per day
do $$
begin
  create unique index if not exists hr_attendance_one_per_day
    on public.hr_attendance (employee_id, work_date);
exception when unique_violation then
  raise notice 'Some people have two records for the same day. The one-per-day rule was not added.';
end $$;

-- 2. Work hours and holidays ----------------------------------
create table if not exists public.hr_work_schedules (
  id text primary key,
  category text not null,
  schedule_json jsonb not null,
  updated_at timestamptz default now()
);

create table if not exists public.hr_holidays (
  id text primary key default gen_random_uuid()::text,
  name_en text not null,
  name_ar text,
  start_date date not null,
  end_date date not null,
  target_category text default 'All',
  notes text,
  created_at timestamptz default now()
);

-- 3. Who may see and change ------------------------------------
-- HR and the manager (main role or extra portal)
create or replace function public.is_hr_or_manager()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role in ('hr', 'manager')
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| array['hr', 'manager'])
  );
$$;

-- The signed-in person's own records (their login id or their HR record id)
create or replace function public.is_own_employee(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select target = auth.uid() or exists (
    select 1 from public.hr_employees h
    where h.id = target and lower(h.email) = lower(auth.jwt() ->> 'email')
  );
$$;

-- Remove every older rule on these three tables, then add the new ones
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname = 'public'
             and tablename in ('hr_attendance', 'hr_work_schedules', 'hr_holidays')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.hr_attendance enable row level security;
alter table public.hr_work_schedules enable row level security;
alter table public.hr_holidays enable row level security;

create policy "attendance read" on public.hr_attendance for select to authenticated
  using (public.is_hr_or_manager() or public.is_own_employee(employee_id));
create policy "attendance add" on public.hr_attendance for insert to authenticated
  with check (public.is_hr_or_manager() or public.is_own_employee(employee_id));
create policy "attendance change" on public.hr_attendance for update to authenticated
  using (public.is_hr_or_manager() or public.is_own_employee(employee_id))
  with check (public.is_hr_or_manager() or public.is_own_employee(employee_id));

create policy "schedules read" on public.hr_work_schedules for select to authenticated using (true);
create policy "schedules write" on public.hr_work_schedules for all to authenticated
  using (public.is_hr_or_manager()) with check (public.is_hr_or_manager());

create policy "holidays read" on public.hr_holidays for select to authenticated using (true);
create policy "holidays write" on public.hr_holidays for all to authenticated
  using (public.is_hr_or_manager()) with check (public.is_hr_or_manager());

-- Live updates on the pages
do $$
declare t text;
begin
  foreach t in array array['hr_attendance', 'hr_work_schedules', 'hr_holidays'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object or undefined_object then null;
    end;
  end loop;
end $$;

commit;
