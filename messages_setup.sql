-- =============================================================
-- Maisarah: Messages page
-- Run once in the Supabase SQL Editor. Safe to run again.
--   * private chats are seen only by the two people
--   * client chats: the manager and Client Relations (CRM) see all; other staff
--     only their own clients (assigned to them, or they have a job for that client)
--   * "Read Only" on the team channel is enforced by the database
--   * attached files are stored privately (10 MB each)
--   * unread counts and a bell notification for new messages
-- =============================================================
begin;

alter table public.messages add column if not exists content text;
alter table public.messages add column if not exists sender_id uuid;
alter table public.messages add column if not exists receiver_id uuid;
alter table public.messages add column if not exists client_id uuid;
alter table public.messages add column if not exists team_channel text;
alter table public.messages add column if not exists is_from_client boolean default false;
alter table public.messages add column if not exists created_at timestamptz not null default now();
alter table public.messages add column if not exists file_path text;
alter table public.messages add column if not exists file_name text;
alter table public.messages add column if not exists file_type text;
create index if not exists messages_client_time on public.messages (client_id, created_at desc);
create index if not exists messages_channel_time on public.messages (team_channel, created_at desc);

create table if not exists public.channel_settings (channel_id text primary key);
alter table public.channel_settings add column if not exists is_readonly boolean not null default false;

alter table public.notifications add column if not exists sender_id uuid;
alter table public.notifications add column if not exists recipient_id uuid;
alter table public.notifications add column if not exists user_id uuid;
alter table public.notifications add column if not exists type text default 'general';
alter table public.notifications add column if not exists is_read boolean default false;
-- Which chat a notification belongs to
alter table public.notifications add column if not exists chat_key text;

-- When each person last opened each chat
create table if not exists public.message_reads (
  user_id uuid not null default auth.uid(),
  chat_key text not null,
  last_read_at timestamptz not null default now(),
  primary key (user_id, chat_key)
);
-- Messages older than this file are not counted as unread
create table if not exists public.chat_start (
  id boolean primary key default true,
  at timestamptz not null default now()
);
insert into public.chat_start (id) values (true) on conflict (id) do nothing;

-- Who is who --------------------------------------------------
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

create or replace function public.is_manager_person(person uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = person
      and (p.role::text = 'manager' or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ? 'manager')
  );
$$;

-- Manager and Client Relations look after every client
create or replace function public.sees_all_clients(person uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = person
      and (p.role::text in ('manager','crm')
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| array['manager','crm'])
  );
$$;

create or replace function public.person_name(person uuid)
returns text language sql stable security definer set search_path = public
as $$
  select coalesce(
    nullif(to_jsonb(p) ->> 'full_name', ''),
    (select nullif(to_jsonb(h) ->> 'full_name', '') from public.hr_employees h
      where h.id::text = p.id::text or lower(h.email) = lower(p.email) limit 1),
    (select nullif(u.raw_user_meta_data ->> 'full_name', '') from auth.users u where u.id = p.id),
    initcap(translate(split_part(p.email, '@', 1), '._-', '   ')),
    'Staff')
  from public.profiles p where p.id = person;
$$;

-- The client records that belong to a client's login (never for staff)
create or replace function public.client_records_of(person uuid)
returns text[] language sql stable security definer set search_path = public
as $$
  select case when public.is_office_person(person) then '{}'::text[] else array(
    select c.id::text from public.clients c
     where to_jsonb(c) ->> 'portal_user_id' = person::text
        or to_jsonb(c) ->> 'user_id' = person::text
        or c.id::text = person::text
    union
    select m.client_id::text from public.business_club_members m
     where m.user_id = person and m.client_id is not null
  ) end;
$$;

-- The login(s) of one client
create or replace function public.client_logins(client text)
returns setof uuid language sql stable security definer set search_path = public
as $$
  select p.id from public.profiles p
  where not public.is_office_person(p.id)
    and (p.id::text = client
      or exists (select 1 from public.clients c where c.id::text = client
                 and (to_jsonb(c) ->> 'portal_user_id' = p.id::text or to_jsonb(c) ->> 'user_id' = p.id::text))
      or exists (select 1 from public.business_club_members m where m.client_id::text = client and m.user_id = p.id));
$$;

-- May the signed-in staff member see this client's chat?
create or replace function public.can_chat_client(client text)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.sees_all_clients(auth.uid())
      or (public.is_office_person(auth.uid()) and (
            exists (select 1 from public.clients c
                     where c.id::text = client and to_jsonb(c) ->> 'assigned_employee_id' = auth.uid()::text)
         or exists (select 1 from public.services s
                     where s.client_id::text = client and to_jsonb(s) ->> 'employee_id' = auth.uid()::text)));
$$;

create or replace function public.team_channel_open()
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_manager_person(auth.uid())
      or not exists (select 1 from public.channel_settings where channel_id = 'team-general' and is_readonly);
$$;

-- Lists the page needs ----------------------------------------
create or replace function public.chat_people()
returns table (id uuid, full_name text, role text, department_id text, job_title text, active boolean)
language sql stable security definer set search_path = public
as $$
  select p.id, public.person_name(p.id), p.role::text, to_jsonb(p) ->> 'department_id',
         (select to_jsonb(h) ->> 'role' from public.hr_employees h
           where h.id::text = p.id::text or lower(h.email) = lower(p.email) limit 1),
         not exists (select 1 from public.hr_employees h
           where (h.id::text = p.id::text or lower(h.email) = lower(p.email)) and to_jsonb(h) ->> 'status' = 'inactive')
  from public.profiles p
  where public.is_office_person(auth.uid()) and public.is_office_person(p.id);
$$;

create or replace function public.chat_clients()
returns table (id text, company_name text, has_login boolean)
language sql stable security definer set search_path = public
as $$
  select c.id::text, to_jsonb(c) ->> 'company_name', exists (select 1 from public.client_logins(c.id::text))
  from public.clients c
  where public.can_chat_client(c.id::text)
    and coalesce(to_jsonb(c) ->> 'is_archived', 'false') <> 'true';
$$;

-- The client record the signed-in client writes to
create or replace function public.my_chat_client_id()
returns text language sql stable security definer set search_path = public
as $$
  select coalesce((public.client_records_of(auth.uid()))[1], auth.uid()::text);
$$;

-- Last message and unread count of every chat the person can see
create or replace function public.chat_summary()
returns table (chat_key text, last_text text, last_at timestamptz, unread int)
language sql stable security invoker set search_path = public
as $$
  with seen as (
    select case
             when m.client_id is not null then 'c:' || m.client_id::text
             when m.team_channel = 'team-general' then 'team-general'
             when m.sender_id = auth.uid() then 'u:' || coalesce(m.receiver_id::text, m.team_channel)
             else 'u:' || m.sender_id::text
           end as key,
           coalesce(nullif(m.content, ''), m.file_name, '') as body, m.created_at, m.sender_id
    from public.messages m
  )
  select s.key,
         (array_agg(s.body order by s.created_at desc))[1],
         max(s.created_at),
         (count(*) filter (where s.sender_id is distinct from auth.uid()
            and s.created_at > coalesce(r.last_read_at, (select at from public.chat_start))))::int
  from seen s
  left join public.message_reads r on r.user_id = auth.uid() and r.chat_key = s.key
  where s.key is not null
  group by s.key;
$$;

create or replace function public.mark_chat_read(chat text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.message_reads (user_id, chat_key, last_read_at) values (auth.uid(), chat, now())
    on conflict (user_id, chat_key) do update set last_read_at = now();
  update public.notifications set is_read = true
   where user_id = auth.uid() and chat_key = chat and is_read is not true;
end $$;

-- Security ----------------------------------------------------
alter table public.messages enable row level security;
alter table public.message_reads enable row level security;
alter table public.chat_start enable row level security;
alter table public.channel_settings enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and permissive = 'PERMISSIVE'
             and tablename in ('messages','message_reads','chat_start','channel_settings')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "sec: read" on public.messages for select to authenticated using (
  case
    when client_id is not null then
      client_id::text = any(public.client_records_of(auth.uid()))
      or client_id = auth.uid()
      or public.can_chat_client(client_id::text)
    when team_channel = 'team-general' then public.is_office_person(auth.uid())
    else coalesce(sender_id = auth.uid() or receiver_id = auth.uid() or team_channel = auth.uid()::text, false)
  end);

create policy "sec: add" on public.messages for insert to authenticated with check (
  sender_id = auth.uid()
  -- only your own uploaded files can be attached
  and (file_path is null or file_path like auth.uid()::text || '/%')
  and case
    when client_id is not null then team_channel is null and receiver_id is null and (
      (is_from_client and (client_id = auth.uid() or client_id::text = any(public.client_records_of(auth.uid()))))
      or (not coalesce(is_from_client, false) and public.can_chat_client(client_id::text)))
    when team_channel = 'team-general' then
      receiver_id is null and public.is_office_person(auth.uid()) and public.team_channel_open()
    else coalesce(public.is_office_person(auth.uid()) and public.is_office_person(receiver_id)
      and team_channel = receiver_id::text, false)
  end);

create policy "sec: own" on public.message_reads for select to authenticated using (user_id = auth.uid());
create policy "sec: read" on public.chat_start for select to authenticated using (true);
create policy "sec: read" on public.channel_settings for select to authenticated
  using (public.is_office_person(auth.uid()));
create policy "sec: write" on public.channel_settings for all to authenticated
  using (public.is_manager_person(auth.uid())) with check (public.is_manager_person(auth.uid()));

-- Older client messages saved under the login id move to the client record
update public.messages m
   set client_id = (public.client_records_of(m.client_id))[1]::uuid
 where m.client_id is not null
   and not exists (select 1 from public.clients c where c.id::text = m.client_id::text)
   and cardinality(public.client_records_of(m.client_id)) = 1;

-- New message: a notification on the bell ----------------------
create or replace function public.notify_message()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  person uuid;
  people uuid[];
  key text;
  heading text;
  body text := left(coalesce(nullif(new.content, ''), new.file_name, ''), 200);
begin
  if new.client_id is not null then
    key := 'c:' || new.client_id::text;
    if new.is_from_client then
      select to_jsonb(c) ->> 'company_name' into heading from public.clients c where c.id = new.client_id;
      people := array(
        select p.id from public.profiles p
        where public.sees_all_clients(p.id)
           or (public.is_office_person(p.id) and (
                exists (select 1 from public.clients c where c.id = new.client_id and to_jsonb(c) ->> 'assigned_employee_id' = p.id::text)
             or exists (select 1 from public.services s where s.client_id::text = new.client_id::text and to_jsonb(s) ->> 'employee_id' = p.id::text))));
    else
      heading := 'Maisarah Team';
      people := array(select public.client_logins(new.client_id::text));
    end if;
  elsif new.team_channel = 'team-general' then
    key := 'team-general';
    heading := 'Team channel: ' || coalesce(public.person_name(new.sender_id), '');
    people := array(select p.id from public.profiles p where public.is_office_person(p.id));
  elsif new.receiver_id is not null then
    key := 'u:' || new.sender_id::text;
    heading := public.person_name(new.sender_id);
    people := array[new.receiver_id];
  else
    return new;
  end if;

  foreach person in array people loop
    continue when person = new.sender_id;
    begin
      -- One unread notification per chat, showing the newest message
      update public.notifications
         set title = coalesce(heading, 'New message'), message = body, created_at = now(), sender_id = new.sender_id
       where user_id = person and chat_key = key and is_read is not true;
      if not found then
        insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, chat_key)
        values (new.sender_id, person, person, coalesce(heading, 'New message'), body, 'general', key);
      end if;
    exception when others then
      -- A notification problem must never stop the message
      raise warning 'message notice: %', sqlerrm;
    end;
  end loop;
  return new;
end $$;

drop trigger if exists notify_message on public.messages;
create trigger notify_message after insert on public.messages
  for each row execute function public.notify_message();

-- Attached files: private -------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "sec: chat files add" on storage.objects;
drop policy if exists "sec: chat files read" on storage.objects;
drop policy if exists "sec: chat files read only own chats" on storage.objects;
drop policy if exists "sec: chat files no change" on storage.objects;
drop policy if exists "sec: chat files no delete" on storage.objects;

create policy "sec: chat files add" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and split_part(name, '/', 1) = auth.uid()::text);
-- A file can be opened by its uploader and by anyone who can see its message
create policy "sec: chat files read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files');
create policy "sec: chat files read only own chats" on storage.objects as restrictive for select to public
  using (bucket_id <> 'chat-files'
     or split_part(name, '/', 1) = auth.uid()::text
     or exists (select 1 from public.messages m where m.file_path = objects.name));
create policy "sec: chat files no change" on storage.objects as restrictive for update to public
  using (bucket_id <> 'chat-files');
create policy "sec: chat files no delete" on storage.objects as restrictive for delete to public
  using (bucket_id <> 'chat-files');

-- Screens update by themselves
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when others then null;   -- already added
end $$;

notify pgrst, 'reload schema';

commit;

select 'Messages are ready' as result;
