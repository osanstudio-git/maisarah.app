-- ============================================================
-- Leave setup: run once in the Supabase SQL Editor.
-- It is safe to run again. It does not delete leave requests.
--   1. Adds the columns the Leave page uses
--   2. Lets the database take days off (and give them back) itself
--   3. Sets who may see and change leave
-- ============================================================

begin;

-- 1. Columns ---------------------------------------------------
alter table public.hr_leave_requests
  add column if not exists decided_by text,
  add column if not exists decided_at timestamptz,
  add column if not exists decision_note text,
  add column if not exists hr_decided_by text,
  add column if not exists hr_decided_at timestamptz,
  add column if not exists hr_note text,
  -- days this request has taken off the balance (0 = none)
  add column if not exists balance_deducted numeric not null default 0;

alter table public.hr_leave_balances
  -- filled when HR enters the real numbers
  add column if not exists set_at timestamptz,
  add column if not exists set_by text;

-- 2. Who is who -------------------------------------------------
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

-- The balance row for a person, who may be known by two ids
create or replace function public.leave_balance_id(target uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select b.employee_id
  from public.hr_leave_balances b
  where b.employee_id = target
     or b.employee_id in (
          select p.id from public.profiles p
            join public.hr_employees h on lower(h.email) = lower(p.email)
           where h.id = target
          union
          select h.id from public.hr_employees h
            join public.profiles p on lower(h.email) = lower(p.email)
           where p.id = target)
  order by (b.set_at is not null) desc, (b.employee_id = target) desc
  limit 1;
$$;

-- Adds `amount` days to a balance (negative takes days off). False if there is no row.
create or replace function public.move_leave_balance(target uuid, leave_type text, amount numeric)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  row_id uuid := public.leave_balance_id(target);
begin
  if leave_type !~* '(annual|sick)' then
    return false;
  end if;
  if row_id is null then
    begin
      insert into public.hr_leave_balances (employee_id) values (target) on conflict do nothing;
      row_id := target;
    exception when foreign_key_violation then
      return false;
    end;
  end if;
  if leave_type ~* 'annual' then
    update public.hr_leave_balances set annual = coalesce(annual, 0) + amount where employee_id = row_id;
  else
    update public.hr_leave_balances set sick = coalesce(sick, 0) + amount where employee_id = row_id;
  end if;
  return found;
end $$;

-- Only the functions above may move balances
revoke execute on function public.move_leave_balance(uuid, text, numeric) from public, anon, authenticated;

create or replace function public.apply_leave_rules()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  counted_before boolean := false;
  counts_now boolean;
begin
  -- Changes made from the app (not from this SQL editor) must follow the roles
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if not public.has_portal(array['hr']) then new.hr_approval := 'Pending'; end if;
      if not public.has_portal(array['manager', 'department_head']) then new.manager_approval := 'Pending'; end if;
    else
      if new.hr_approval::text is distinct from old.hr_approval::text and not public.has_portal(array['hr']) then
        raise exception 'Only HR can confirm or refuse leave.';
      end if;
      if new.manager_approval::text is distinct from old.manager_approval::text
         and not public.has_portal(array['manager', 'department_head']) then
        raise exception 'Only the manager or department head can approve this.';
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.balance_deducted := 0;
  else
    new.balance_deducted := old.balance_deducted;
    counted_before := coalesce(old.hr_approval::text, '') = 'Approved' and coalesce(old.manager_approval::text, '') <> 'Rejected';
  end if;
  counts_now := coalesce(new.hr_approval::text, '') = 'Approved' and coalesce(new.manager_approval::text, '') <> 'Rejected';

  if counts_now and not counted_before then
    if public.move_leave_balance(new.employee_id, new.type::text, -new.days::numeric) then
      new.balance_deducted := new.days;
    end if;
  elsif counted_before and not counts_now and new.balance_deducted > 0 then
    perform public.move_leave_balance(old.employee_id, old.type::text, old.balance_deducted);
    new.balance_deducted := 0;
  end if;
  return new;
end $$;

create or replace function public.return_deleted_leave()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if old.balance_deducted > 0 then
    perform public.move_leave_balance(old.employee_id, old.type::text, old.balance_deducted);
  end if;
  return old;
end $$;

drop trigger if exists hr_leave_rules on public.hr_leave_requests;
create trigger hr_leave_rules before insert or update on public.hr_leave_requests
  for each row execute function public.apply_leave_rules();

drop trigger if exists hr_leave_returned on public.hr_leave_requests;
create trigger hr_leave_returned after delete on public.hr_leave_requests
  for each row execute function public.return_deleted_leave();

-- 3. Who may see and change ------------------------------------
-- Remove every older rule on these two tables, then add the new ones
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname = 'public'
             and tablename in ('hr_leave_requests', 'hr_leave_balances')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.hr_leave_requests enable row level security;
alter table public.hr_leave_balances enable row level security;

create policy "leave read" on public.hr_leave_requests for select to authenticated
  using (public.has_portal(array['hr', 'manager', 'department_head']) or public.is_own_employee(employee_id));
create policy "leave add" on public.hr_leave_requests for insert to authenticated
  with check (public.has_portal(array['hr', 'manager']) or public.is_own_employee(employee_id));
create policy "leave change" on public.hr_leave_requests for update to authenticated
  using (public.has_portal(array['hr', 'manager', 'department_head']))
  with check (public.has_portal(array['hr', 'manager', 'department_head']));
create policy "leave delete" on public.hr_leave_requests for delete to authenticated
  using (public.has_portal(array['hr', 'manager']));

create policy "balance read" on public.hr_leave_balances for select to authenticated
  using (public.has_portal(array['hr', 'manager']) or public.is_own_employee(employee_id));
create policy "balance add" on public.hr_leave_balances for insert to authenticated
  with check (public.has_portal(array['hr']));
create policy "balance change" on public.hr_leave_balances for update to authenticated
  using (public.has_portal(array['hr'])) with check (public.has_portal(array['hr']));
create policy "balance delete" on public.hr_leave_balances for delete to authenticated
  using (public.has_portal(array['hr', 'manager']));

-- Live updates on the pages
do $$
declare t text;
begin
  foreach t in array array['hr_leave_requests', 'hr_leave_balances'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object or undefined_object then null;
    end;
  end loop;
end $$;

-- Make the new columns visible to the app straight away
notify pgrst, 'reload schema';

commit;
