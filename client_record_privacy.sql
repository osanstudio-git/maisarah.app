-- =============================================================
-- Maisarah: the company record is for the office only
-- Run once in the Supabase SQL Editor, just before the new app version is pushed.
-- Safe to run again. It does not delete or change any data.
--   * only staff can read or change the "clients" table
--   * the client portal gets only the safe fields, from my_company() and my_contact()
-- To undo: drop policy "sec: office only" on public.clients;
-- =============================================================
begin;

-- The company name of the signed-in client, and the staff member who looks after them
create or replace function public.my_contact()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'client_id',    c.id,
    'company_name', c.company_name,
    'name',         trim(p.full_name),
    'phone',        to_jsonb(p) ->> 'phone')
  from public.clients c
  left join public.profiles p on p.id::text = to_jsonb(c) ->> 'assigned_employee_id'
  where c.id::text = (public.client_records_of(auth.uid()))[1];
$$;
revoke all on function public.my_contact() from public, anon;
grant execute on function public.my_contact() to authenticated;

-- "Restrictive" limits every other rule on the table, also older open ones
alter table public.clients enable row level security;
drop policy if exists "sec: office only" on public.clients;
create policy "sec: office only" on public.clients as restrictive for all to public
  using ((select public.is_office_person(auth.uid())))
  with check ((select public.is_office_person(auth.uid())));

notify pgrst, 'reload schema';
commit;

-- Result: the rule is on (true), logins that can open company records, logins that cannot
select exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'clients'
                 and policyname = 'sec: office only' and permissive = 'RESTRICTIVE') as rule_is_on,
       count(*) filter (where public.is_office_person(p.id))     as staff_logins,
       count(*) filter (where not public.is_office_person(p.id)) as client_logins
from public.profiles p;
