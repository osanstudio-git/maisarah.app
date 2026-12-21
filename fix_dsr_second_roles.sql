-- ============================================================
-- DSR register: count a person's second roles too.
-- Before: only the main role counted, so someone whose main role is
-- "employee" and who also works as accountant could not verify, edit
-- or delete other people's lines (the change was silently refused).
-- Run once in the Supabase SQL Editor. Safe to run again. Changes no data.
-- ============================================================

begin;

-- Same helper as security_rules.sql: main role or any second role
create or replace function public.has_portal(wanted text[])
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role::text = any(wanted)
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| wanted)
  );
$$;

alter table public.dsr_entries enable row level security;

drop policy if exists "Authenticated staff read dsr_entries" on public.dsr_entries;
create policy "Authenticated staff read dsr_entries"
on public.dsr_entries for select to authenticated
using (
  public.has_portal(array['accountant','manager','department_head','employee','hr','crm','sales','b2b_coordinator'])
);

drop policy if exists "Authenticated staff insert dsr_entries" on public.dsr_entries;
create policy "Authenticated staff insert dsr_entries"
on public.dsr_entries for insert to authenticated
with check (
  public.has_portal(array['accountant','manager','department_head'])
  or (public.has_portal(array['employee']) and (employee_id is null or employee_id = auth.uid()))
);

drop policy if exists "Authenticated staff update dsr_entries" on public.dsr_entries;
create policy "Authenticated staff update dsr_entries"
on public.dsr_entries for update to authenticated
using (
  public.has_portal(array['accountant','manager','department_head'])
  or (public.has_portal(array['employee'])
      and (employee_id is null or employee_id = auth.uid())
      and coalesce(verified_by_accountant, false) = false)
)
with check (
  public.has_portal(array['accountant','manager','department_head'])
  or (public.has_portal(array['employee']) and (employee_id is null or employee_id = auth.uid()))
);

drop policy if exists "Privileged staff delete dsr_entries" on public.dsr_entries;
create policy "Privileged staff delete dsr_entries"
on public.dsr_entries for delete to authenticated
using (
  public.has_portal(array['accountant','manager'])
  or (public.has_portal(array['employee','department_head'])
      and employee_id = auth.uid()
      and coalesce(verified_by_accountant, false) = false)
);

commit;

-- Result: people who can now act as accountant on the register
select p.full_name, p.role::text as main_role, to_jsonb(p.secondary_roles) as second_roles
  from public.profiles p
 where p.role::text <> 'accountant'
   and coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ? 'accountant'
 order by 1;
