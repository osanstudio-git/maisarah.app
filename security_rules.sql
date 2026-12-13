-- ============================================================
-- Who may see and change what, by role. Run once in the Supabase SQL Editor.
-- Safe to run again. It does not delete or change any data.
-- It first saves your current rules, so security_rules_undo.sql can put them back.
--
--   HR files          HR and manager
--   Salaries          HR, manager, accountant (each person also sees their own)
--   Employee records  HR, manager, accountant, department head, CRM (each person their own)
--   Daily work        all staff
--   Clients           only their own records
--   Anyone else       nothing
-- ============================================================

begin;

-- 1. Who is who -------------------------------------------------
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

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public
as $$
  select public.has_portal(array['manager','hr','accountant','employee','department_head','crm','sales','b2b_coordinator']);
$$;

-- The client records that belong to the signed-in person
create or replace function public.my_client_ids()
returns text[] language sql stable security definer set search_path = public
as $$
  select array(
    select auth.uid()::text
    union
    select c.id::text from public.clients c
     where to_jsonb(c) ->> 'user_id' = auth.uid()::text
        or to_jsonb(c) ->> 'portal_user_id' = auth.uid()::text
    union
    select m.client_id::text from public.business_club_members m
     where m.user_id = auth.uid() and m.client_id is not null
  );
$$;

-- The signed-in person's own staff ids (login id and HR record id)
create or replace function public.my_staff_ids()
returns text[] language sql stable security definer set search_path = public
as $$
  select array(
    select auth.uid()::text
    union
    select h.id::text from public.hr_employees h
     where lower(h.email) = lower(auth.jwt() ->> 'email')
  );
$$;

-- The staff member looking after the signed-in client
create or replace function public.my_contact_ids()
returns text[] language sql stable security definer set search_path = public
as $$
  select array(
    select to_jsonb(c) ->> 'assigned_employee_id' from public.clients c
     where c.id::text = any(public.my_client_ids())
  );
$$;

-- Nobody can give themselves a staff role
create or replace function public.guard_profile_roles()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- Server functions and the SQL editor have no signed-in user
  if auth.uid() is null or public.has_portal(array['manager','hr']) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.role := 'client';
    new.secondary_roles := '{}';
  elsif new.role is distinct from old.role
     or new.secondary_roles is distinct from old.secondary_roles
     or new.client_type is distinct from old.client_type then
    raise exception 'Only HR or a manager can change roles';
  end if;
  return new;
end $$;

drop trigger if exists guard_profile_roles on public.profiles;
create trigger guard_profile_roles before insert or update on public.profiles
  for each row execute function public.guard_profile_roles();

-- 2. Save today's rules, then remove the open ones --------------
create table if not exists public.security_policy_backup (
  tablename text, policyname text, permissive text, roles text[], cmd text, qual text, with_check text,
  primary key (tablename, policyname)
);
alter table public.security_policy_backup enable row level security;

do $$
declare
  t text;
  r record;
  tables text[] := array[
    'profiles','clients','services','invoices','receipts','client_jobs','crm_leads','leads','quotations',
    'messages','documents','notifications','activity_log','announcements','channel_settings',
    'business_club_invites','service_catalog',
    'hr_employees','hr_recruits','hr_requests','hr_payroll_runs','payslip_records','payroll_transactions',
    'hr_contracts','hr_disciplinary','hr_documents','hr_performance','hr_terminations'];
begin
  foreach t in array tables loop
    continue when to_regclass('public.' || t) is null;
    -- Saved only the first time, so running again does not overwrite the original rules
    if not exists (select 1 from public.security_policy_backup b where b.tablename = t) then
      insert into public.security_policy_backup
        select p.tablename, p.policyname, p.permissive, p.roles::text[], p.cmd, p.qual, p.with_check
        from pg_policies p where p.schemaname = 'public' and p.tablename = t;
    end if;
    for r in select policyname from pg_policies p
             where p.schemaname = 'public' and p.tablename = t and p.permissive = 'PERMISSIVE'
               and (p.qual = 'true' or p.with_check = 'true'
                    or p.policyname like 'sec: %'
                    or (t = 'notifications' and p.policyname = 'notif_own')
                    -- These also let a client change or delete their own records
                    or (t = 'clients' and p.policyname = 'Staff can manage clients')
                    or (t = 'invoices' and p.policyname = 'Staff can manage invoices')
                    or (t = 'receipts' and p.policyname = 'Staff can manage receipts'))
    loop
      execute format('drop policy %I on public.%I', r.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- 3. The new rules ----------------------------------------------
-- A rule is skipped when its table does not exist
create or replace function pg_temp.rule(t text, name text, cmd text, cond text)
returns void language plpgsql as $$
begin
  if to_regclass('public.' || t) is null then return; end if;
  execute format('create policy %I on public.%I for %s to authenticated %s', 'sec: ' || name, t, cmd,
    case cmd
      when 'insert' then format('with check (%s)', cond)
      when 'select' then format('using (%s)', cond)
      when 'delete' then format('using (%s)', cond)
      else format('using (%s) with check (%s)', cond, cond)
    end);
end $$;

-- Daily work: all staff
select pg_temp.rule(t, 'staff', 'all', 'public.is_staff()')
  from unnest(array['clients','services','invoices','receipts','client_jobs','crm_leads','leads','quotations','messages','documents']) t;

-- Clients: their own records only
select pg_temp.rule('clients', 'own read', 'select', '(to_jsonb(clients.*) ->> ''id'') = any(public.my_client_ids())');
select pg_temp.rule(t, 'own read', 'select', format('(to_jsonb(%I.*) ->> ''client_id'') = any(public.my_client_ids())', t))
  from unnest(array['services','invoices','receipts','documents','messages']) t;
select pg_temp.rule(t, 'own add', 'insert', format('(to_jsonb(%I.*) ->> ''client_id'') = any(public.my_client_ids())', t))
  from unnest(array['services','documents']) t;
select pg_temp.rule('messages', 'own add', 'insert',
  '(to_jsonb(messages.*) ->> ''client_id'') = any(public.my_client_ids()) and (to_jsonb(messages.*) ->> ''sender_id'') = auth.uid()::text');

-- Profiles
select pg_temp.rule('profiles', 'read', 'select',
  'id = auth.uid() or public.is_staff() or id::text = any(public.my_contact_ids())');
select pg_temp.rule('profiles', 'add by HR', 'insert', 'public.has_portal(array[''hr'',''manager''])');

-- Notifications: your rules for reading and marking as read stay.
-- Any signed-in person may send one (work, leave and request notices).
select pg_temp.rule('notifications', 'send', 'insert', 'auth.uid() is not null');
select pg_temp.rule('notifications', 'own', 'all', '(to_jsonb(notifications.*) ->> ''user_id'') = auth.uid()::text');

-- HR files
select pg_temp.rule(t, 'hr', 'all', 'public.has_portal(array[''hr'',''manager''])')
  from unnest(array['hr_contracts','hr_disciplinary','hr_documents','hr_performance','hr_terminations','hr_recruits','hr_requests','hr_employees']) t;
select pg_temp.rule('hr_recruits', 'department head read', 'select', 'public.has_portal(array[''department_head''])');
select pg_temp.rule('hr_requests', 'own read', 'select', '(to_jsonb(hr_requests.*) ->> ''employee_id'') = any(public.my_staff_ids())');
select pg_temp.rule('hr_requests', 'own add', 'insert', '(to_jsonb(hr_requests.*) ->> ''employee_id'') = any(public.my_staff_ids())');
select pg_temp.rule('hr_employees', 'read', 'select',
  'public.has_portal(array[''accountant'',''department_head'',''crm'']) or (to_jsonb(hr_employees.*) ->> ''id'') = any(public.my_staff_ids())');

-- Salaries
select pg_temp.rule(t, 'pay', 'all', 'public.has_portal(array[''hr'',''manager'',''accountant''])')
  from unnest(array['hr_payroll_runs','payslip_records','payroll_transactions']) t;
select pg_temp.rule('hr_payroll_runs', 'own read', 'select', '(to_jsonb(hr_payroll_runs.*) ->> ''employee_id'') = any(public.my_staff_ids())');

-- Office
select pg_temp.rule('activity_log', 'add', 'insert', 'auth.uid() is not null');
select pg_temp.rule('activity_log', 'read', 'select', 'public.has_portal(array[''manager''])');
select pg_temp.rule('announcements', 'read', 'select', 'public.is_staff()');
select pg_temp.rule('announcements', 'write', 'all', 'public.has_portal(array[''manager'',''hr''])');
select pg_temp.rule('channel_settings', 'read', 'select', 'public.is_staff()');
select pg_temp.rule('channel_settings', 'write', 'all', 'public.has_portal(array[''manager'',''hr''])');
select pg_temp.rule('business_club_invites', 'club team', 'all', 'public.has_portal(array[''manager'',''crm'',''sales''])');
select pg_temp.rule('service_catalog', 'read', 'select', 'auth.uid() is not null');
select pg_temp.rule('service_catalog', 'write', 'all', 'public.has_portal(array[''manager'',''department_head''])');

notify pgrst, 'reload schema';

commit;

-- 4. Please send this result back -------------------------------
-- What happens automatically when a new account is created
select t.tgname as trigger_name, pg_get_functiondef(t.tgfoid) as what_it_does
from pg_trigger t
where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal;
