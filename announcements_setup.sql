-- =============================================================
-- Maisarah: staff announcements
-- Run once in the Supabase SQL Editor. Safe to run again.
--   * the manager (or HR) writes an announcement
--   * every staff member gets a notification on the bell
--   * each person presses "Got it", and the manager sees who did
-- Clients cannot see announcements.
-- =============================================================
begin;

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid()
);
alter table public.announcements add column if not exists title text;
alter table public.announcements add column if not exists content text;
alter table public.announcements add column if not exists target_role text;
alter table public.announcements add column if not exists created_at timestamptz not null default now();
alter table public.announcements add column if not exists sent_by uuid default auth.uid();

alter table public.notifications add column if not exists sender_id uuid;
alter table public.notifications add column if not exists recipient_id uuid;
alter table public.notifications add column if not exists user_id uuid;
alter table public.notifications add column if not exists type text default 'general';
alter table public.notifications add column if not exists is_read boolean default false;
-- Which announcement a notification belongs to (text, so any id type fits)
alter table public.notifications add column if not exists announcement_id text;

-- Who has pressed "Got it"
do $$
declare id_type text;
begin
  select format_type(atttypid, atttypmod) into id_type
    from pg_attribute where attrelid = 'public.announcements'::regclass and attname = 'id';
  execute format('create table if not exists public.announcement_reads (
    announcement_id %s not null references public.announcements(id) on delete cascade,
    user_id uuid not null default auth.uid(),
    read_at timestamptz not null default now(),
    primary key (announcement_id, user_id))', id_type);
end $$;

-- Is this person staff (any role except client)?
create or replace function public.is_office_person(person uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = person
      and (p.role::text = any(array['manager','hr','accountant','employee','department_head','crm','sales','b2b_coordinator'])
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?|
              array['manager','hr','accountant','employee','department_head','crm','sales','b2b_coordinator'])
  );
$$;

create or replace function public.can_announce()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role::text in ('manager','hr')
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| array['manager','hr'])
  );
$$;

-- Security: staff read, manager and HR write
alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('announcements','announcement_reads')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "sec: read" on public.announcements for select to authenticated
  using (public.is_office_person(auth.uid()));
create policy "sec: write" on public.announcements for all to authenticated
  using (public.can_announce()) with check (public.can_announce());

-- A person marks only their own; only the manager and HR see everyone's
create policy "sec: read" on public.announcement_reads for select to authenticated
  using (user_id = auth.uid() or public.can_announce());
create policy "sec: add own" on public.announcement_reads for insert to authenticated
  with check (user_id = auth.uid() and public.is_office_person(auth.uid()));

-- A new announcement puts a notification on every staff member's bell
create or replace function public.announce_to_staff()
returns trigger language plpgsql security definer set search_path = public
as $$
declare person record;
begin
  for person in
    select p.id from public.profiles p
    where public.is_office_person(p.id) and p.id is distinct from new.sent_by
  loop
    begin
      insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, announcement_id)
      values (new.sent_by, person.id, person.id, new.title, new.content, 'general', new.id::text);
    exception when others then
      -- One broken account must not stop the others
      raise warning 'announcement notice: %', sqlerrm;
    end;
  end loop;
  return new;
end $$;

drop trigger if exists announce_to_staff on public.announcements;
create trigger announce_to_staff after insert on public.announcements
  for each row execute function public.announce_to_staff();

-- Deleting an announcement takes its notifications with it
create or replace function public.withdraw_announcement()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  delete from public.notifications where announcement_id = old.id::text;
  return old;
end $$;

drop trigger if exists withdraw_announcement on public.announcements;
create trigger withdraw_announcement after delete on public.announcements
  for each row execute function public.withdraw_announcement();

-- Screens update by themselves
do $$
declare t text;
begin
  foreach t in array array['announcements','announcement_reads','notifications'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null;   -- already added
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;

select 'Announcements are ready' as result;
