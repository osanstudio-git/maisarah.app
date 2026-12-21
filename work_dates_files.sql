-- =============================================================
-- Maisarah: Phase 1, steps 3 and 4
-- Run once in the Supabase SQL Editor, BEFORE the new app version is used.
-- Safe to run again. It does not delete anything.
--   3. Expected date of a work and its history
--      - Staff give the client an expected date. Changing it needs a reason, and the client is told.
--      - Every status change is recorded: who and when. The client sees the dates, not the names.
--   4. Files needed from the client
--      - Staff list the files they need, one by one.
--      - The client sends each file against its line.
--      - Staff accept each file or return it with a reason. The client sees what is still missing.
-- If client_portal_requests.sql is ever run again, run this file again after it (both write my_works).
-- =============================================================
begin;

-- 3. Expected date and history ---------------------------------
alter table public.services add column if not exists estimated_date date;
alter table public.services add column if not exists estimated_note text;

create table if not exists public.work_history (
  id bigint generated always as identity primary key,
  work_id uuid not null references public.services(id) on delete cascade,
  kind text not null check (kind in ('status', 'estimate')),
  status text,
  estimated_date date,
  note text,
  done_by uuid,
  done_at timestamptz not null default now()
);
create index if not exists work_history_work on public.work_history (work_id, done_at);
alter table public.work_history enable row level security;
drop policy if exists "sec: office reads" on public.work_history;
create policy "sec: office reads" on public.work_history for select to authenticated
  using ((select public.is_office_person(auth.uid())));
-- Written only by the trigger below; clients read it through my_works()
revoke all on public.work_history from anon, authenticated;
grant select on public.work_history to authenticated;

-- What existed before today: the dates already saved on each work
insert into public.work_history (work_id, kind, status, done_at)
select s.id, 'status', e.status, e.at
  from public.services s
  cross join lateral (values
    ('pending',   coalesce((to_jsonb(s) ->> 'created_at')::timestamptz, now())),
    ('ongoing',   (to_jsonb(s) ->> 'started_at')::timestamptz),
    ('completed', case when s.status::text = 'completed' then (to_jsonb(s) ->> 'completed_at')::timestamptz end)
  ) as e(status, at)
 where e.at is not null
   and not exists (select 1 from public.work_history h where h.work_id = s.id);

create or replace function public.log_work_history()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.status::text is distinct from old.status::text then
    insert into public.work_history (work_id, kind, status, done_by)
    values (new.id, 'status', coalesce(new.status::text, 'pending'), auth.uid());
  end if;
  if new.estimated_date is not null
     and (tg_op = 'INSERT' or new.estimated_date is distinct from old.estimated_date) then
    insert into public.work_history (work_id, kind, estimated_date, note, done_by)
    values (new.id, 'estimate', new.estimated_date, nullif(trim(coalesce(new.estimated_note, '')), ''), auth.uid());
  end if;
  return null;
exception when others then
  -- History must never stop the work from being saved
  raise warning 'work history: %', sqlerrm;
  return null;
end $$;
revoke all on function public.log_work_history() from public, anon, authenticated;
drop trigger if exists log_work_history on public.services;
create trigger log_work_history after insert or update of status, estimated_date on public.services
  for each row execute function public.log_work_history();

-- Staff set or change the expected date. It runs with the person's own rights,
-- so only someone who may change the work can change its date.
create or replace function public.set_work_estimate(p_work uuid, p_date date, p_reason text default null)
returns void language plpgsql security invoker set search_path = public
as $$
declare
  v_old date;
  v_status text;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
begin
  if not public.is_office_person(auth.uid()) then raise exception 'Only the office can set the date'; end if;
  select estimated_date, status::text into v_old, v_status
    from public.services where id = p_work for update;
  if not found then raise exception 'not_found'; end if;
  if v_status in ('completed', 'cancelled') then raise exception 'work_closed'; end if;
  if p_date is null then raise exception 'date_needed'; end if;
  if p_date < (now() at time zone 'Asia/Muscat')::date then raise exception 'date_in_past'; end if;
  if p_date is not distinct from v_old then return; end if;
  if v_old is not null and v_reason is null then raise exception 'reason_needed'; end if;

  update public.services set estimated_date = p_date, estimated_note = v_reason where id = p_work;
  if not found then raise exception 'not_allowed'; end if;
  perform public.tell_client_estimate(p_work);
end $$;
revoke all on function public.set_work_estimate(uuid, date, text) from public, anon;
grant execute on function public.set_work_estimate(uuid, date, text) to authenticated;

-- The notice to the client about the date (called by set_work_estimate)
create or replace function public.tell_client_estimate(p_work uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  w record;
  changed boolean;
  person uuid;
begin
  if not public.is_office_person(auth.uid()) then return; end if;
  select id, title, client_id::text as client, estimated_date, estimated_note into w from public.services where id = p_work;
  if w.estimated_date is null then return; end if;
  changed := (select count(*) from public.work_history h where h.work_id = p_work and h.kind = 'estimate') > 1;
  for person in select public.client_logins(w.client) loop
    insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
    values (auth.uid(), person, person,
            case when changed then 'Expected date changed · تغيّر الموعد المتوقع' else 'Expected completion date · الموعد المتوقع للإنجاز' end,
            concat_ws(' · ', w.title, to_char(w.estimated_date, 'DD Mon YYYY'), w.estimated_note), 'general', 'services', w.id);
  end loop;
exception when others then
  raise warning 'estimate notice: %', sqlerrm;
end $$;
revoke all on function public.tell_client_estimate(uuid) from public, anon;
grant execute on function public.tell_client_estimate(uuid) to authenticated;

-- History of one work for the office, with the names of the people
create or replace function public.work_history_of(p_work uuid)
returns table (done_at timestamptz, kind text, status text, estimated_date date, note text, done_by_name text)
language sql stable security definer set search_path = public
as $$
  select h.done_at, h.kind, h.status, h.estimated_date, h.note,
         case when h.done_by is null then null else public.person_name(h.done_by) end
    from public.work_history h
   where h.work_id = p_work and public.is_office_person(auth.uid())
   order by h.done_at, h.id;
$$;
revoke all on function public.work_history_of(uuid) from public, anon;
grant execute on function public.work_history_of(uuid) to authenticated;

-- 4. Files needed from the client ------------------------------
create table if not exists public.work_files_needed (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.services(id) on delete cascade,
  client_id text,
  name text not null,
  note text,
  status text not null default 'waiting' check (status in ('waiting', 'sent', 'accepted', 'returned')),
  return_reason text,
  file_path text,
  file_name text,
  sent_at timestamptz,
  sent_by uuid,
  checked_at timestamptz,
  checked_by uuid,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists work_files_needed_work on public.work_files_needed (work_id, created_at);
create index if not exists work_files_needed_client on public.work_files_needed (client_id);
alter table public.work_files_needed enable row level security;
drop policy if exists "sec: office reads" on public.work_files_needed;
create policy "sec: office reads" on public.work_files_needed for select to authenticated
  using ((select public.is_office_person(auth.uid())));
-- Changed only by the functions below; clients read it through my_works()
revoke all on public.work_files_needed from anon, authenticated;
grant select on public.work_files_needed to authenticated;

-- Staff ask for files. Names already waiting on this work are not added twice.
create or replace function public.ask_client_files(p_work uuid, p_names text[], p_note text default null)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  w record;
  added text[] := '{}';
  item text;
  person uuid;
begin
  if not public.is_office_person(auth.uid()) then raise exception 'Only the office can ask for files'; end if;
  select id, title, client_id::text as client, status::text as status into w from public.services where id = p_work;
  if not found then raise exception 'not_found'; end if;
  if w.client is null then raise exception 'no_client'; end if;
  if w.status in ('completed', 'cancelled') then raise exception 'work_closed'; end if;

  foreach item in array (coalesce(p_names, '{}'::text[]))[1:20] loop
    item := left(trim(item), 120);
    continue when item = '' or item = any(added);
    continue when exists (select 1 from public.work_files_needed f
                           where f.work_id = p_work and lower(f.name) = lower(item) and f.status in ('waiting', 'returned', 'sent'));
    insert into public.work_files_needed (work_id, client_id, name, note, created_by)
    values (p_work, w.client, item, nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid());
    added := added || item;
  end loop;

  if cardinality(added) > 0 then
    begin
      for person in select public.client_logins(w.client) loop
        insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
        values (auth.uid(), person, person, 'We need files from you · نحتاج ملفات منك',
                w.title || ': ' || array_to_string(added, ', '), 'general', 'services', w.id);
      end loop;
    exception when others then
      raise warning 'files notice: %', sqlerrm;
    end;
  end if;
  return cardinality(added);
end $$;
revoke all on function public.ask_client_files(uuid, text[], text) from public, anon;
grant execute on function public.ask_client_files(uuid, text[], text) to authenticated;

-- Staff remove a line asked by mistake, while nothing was sent for it
create or replace function public.remove_client_file(p_item uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_office_person(auth.uid()) then raise exception 'Only the office can remove it'; end if;
  delete from public.work_files_needed where id = p_item and status = 'waiting' and file_path is null;
  if not found then raise exception 'already_sent'; end if;
end $$;
revoke all on function public.remove_client_file(uuid) from public, anon;
grant execute on function public.remove_client_file(uuid) to authenticated;

-- Staff accept a file, or return it with a reason (the client is told)
create or replace function public.check_client_file(p_item uuid, p_accept boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare
  f record;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
  person uuid;
begin
  if not public.is_office_person(auth.uid()) then raise exception 'Only the office can check files'; end if;
  select n.*, s.title into f from public.work_files_needed n join public.services s on s.id = n.work_id
   where n.id = p_item for update of n;
  if not found then raise exception 'not_found'; end if;
  if f.status <> 'sent' then raise exception 'not_sent'; end if;
  if not p_accept and v_reason is null then raise exception 'reason_needed'; end if;

  update public.work_files_needed
     set status = case when p_accept then 'accepted' else 'returned' end,
         return_reason = case when p_accept then null else v_reason end,
         checked_at = now(), checked_by = auth.uid()
   where id = p_item;

  if not p_accept then
    begin
      for person in select public.client_logins(f.client_id) loop
        insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
        values (auth.uid(), person, person, 'Please send this file again · يرجى إرسال هذا الملف مرة أخرى',
                concat_ws(' · ', f.title, f.name, v_reason), 'general', 'services', f.work_id);
      end loop;
    exception when others then
      raise warning 'file returned notice: %', sqlerrm;
    end;
  end if;
end $$;
revoke all on function public.check_client_file(uuid, boolean, text) from public, anon;
grant execute on function public.check_client_file(uuid, boolean, text) to authenticated;

-- The client sends the file for one line. The file is uploaded first to the client's own folder.
create or replace function public.send_client_file(p_item uuid, p_path text, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  f record;
  person uuid;
begin
  if auth.uid() is null or public.is_office_person(auth.uid()) then raise exception 'Only the client can send it'; end if;
  select n.*, s.title, s.employee_id, coalesce(c.company_name, '') as company into f
    from public.work_files_needed n
    join public.services s on s.id = n.work_id
    left join public.clients c on c.id::text = n.client_id
   where n.id = p_item and n.client_id = any(public.client_records_of(auth.uid()))
   for update of n;
  if not found then raise exception 'not_found'; end if;
  if f.status = 'accepted' then raise exception 'already_accepted'; end if;
  if coalesce(p_path, '') not like 'companies/' || f.client_id || '/uploads/%' or p_path like '%..%' then
    raise exception 'wrong_place';
  end if;

  update public.work_files_needed
     set status = 'sent', file_path = p_path, file_name = nullif(left(trim(coalesce(p_name, '')), 200), ''),
         sent_at = now(), sent_by = auth.uid(), return_reason = null, checked_at = null, checked_by = null
   where id = p_item;

  begin
    for person in
      select distinct x from unnest(array[f.employee_id, f.created_by]) x where x is not null
    loop
      insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
      values (auth.uid(), person, person, 'Client sent a file · أرسل العميل ملفاً',
              concat_ws(' · ', nullif(f.company, ''), f.title, f.name), 'general', 'services', f.work_id);
    end loop;
  exception when others then
    raise warning 'file sent notice: %', sqlerrm;
  end;
end $$;
revoke all on function public.send_client_file(uuid, text, text) from public, anon;
grant execute on function public.send_client_file(uuid, text, text) to authenticated;

-- 3 and 4 for the client: my_works() now also gives the date, the history and the files
create or replace function public.my_works()
returns setof jsonb language sql stable security definer set search_path = public
as $$
  with mine as (
    select s.id, s.client_id, to_jsonb(s) as j,
           lower(trim(s.title)) as name,
           count(*) over (partition by s.client_id, lower(trim(s.title))) as same_name
      from public.services s
     where (s.client_id::text = auth.uid()::text
        or s.client_id::text = any(public.client_records_of(auth.uid())))
       and coalesce(s.status::text, '') <> 'cancelled'
  ), lines as (
    select m.id as work, d.status::text as status, coalesce(d.amount, 0) as amount, coalesce(d.paid_amount, 0) as paid,
           coalesce(d.remaining_balance, 0) as remaining, coalesce((to_jsonb(d) ->> 'total_agreed_amount')::numeric, 0) as agreed
      from mine m join public.dsr_entries d on d.service_id = m.id
    union all
    -- A sale entered without choosing the work, when only one work of this client has that name
    select m.id, d.status::text, coalesce(d.amount, 0), coalesce(d.paid_amount, 0),
           coalesce(d.remaining_balance, 0), coalesce((to_jsonb(d) ->> 'total_agreed_amount')::numeric, 0)
      from mine m join public.dsr_entries d
        on d.service_id is null and d.client_id = m.client_id and lower(trim(d.service_name)) = m.name
     where m.same_name = 1
       and not exists (select 1 from public.dsr_entries x where x.service_id = m.id)
  ), amounts as (
    select work,
           case when status in ('Paid', 'Partial') then case when paid > 0 then paid else amount end else 0 end as received,
           case when status = 'Unpaid' then coalesce(nullif(amount, 0), nullif(remaining, 0), agreed)
                when status = 'Partial' then case when remaining > 0 then remaining
                  else greatest(agreed - case when paid > 0 then paid else amount end, 0) end
                else 0 end as owing
      from lines
  ), sums as (
    select work, sum(received) as received, sum(owing) as owing from amounts group by work
  ), money as (
    select m.*, s.received,
           case when s.work is null then null
                else greatest(s.owing, case
                  -- repeating works are paid again each period, so only the register decides
                  when coalesce(m.j ->> 'duration_type', '') in ('monthly', 'quarterly', 'half_yearly', 'annual', 'yearly', 'recurring') then 0
                  else coalesce(nullif((m.j ->> 'charge_amount')::numeric, 0), (m.j ->> 'budget')::numeric, 0) - s.received end, 0)
           end as owing
      from mine m left join sums s on s.work = m.id
  )
  select jsonb_build_object(
    'id',             j ->> 'id',
    'title',          j ->> 'title',
    'status',         j ->> 'status',
    'department_id',  j ->> 'department_id',
    'charge_amount',  j -> 'charge_amount',
    'budget',         j -> 'budget',
    'payment_status', case when received is null then j ->> 'payment_status'
                           when received <= 0 then 'unpaid'
                           when owing > 0.0005 then 'partially_paid'
                           else 'paid' end,
    'received',       received,
    'owing',          case when received <= 0 then nullif(owing, 0) else owing end,
    'created_at',     j ->> 'created_at',
    'completed_at',   j ->> 'completed_at',
    'need', case when j ->> 'wait_since' is not null and j ->> 'wait_client_note' is not null
                  and coalesce(j ->> 'wait_reason', '') <> 'busy' and j ->> 'status' <> 'completed'
      then jsonb_build_object('reason', j ->> 'wait_reason', 'note', j ->> 'wait_client_note',
                              'since', j ->> 'wait_since', 'answered_at', j ->> 'wait_answered_at') end,
    'estimated_date', case when j ->> 'status' <> 'completed' then j ->> 'estimated_date' end,
    -- Dates only: the client does not see who made each change
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', h.done_at, 'kind', h.kind, 'status', h.status,
                                                             'date', h.estimated_date, 'note', h.note) order by h.done_at, h.id), '[]'::jsonb)
                  from public.work_history h where h.work_id = money.id),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'note', f.note, 'status', f.status,
                                                           'reason', f.return_reason, 'file_name', f.file_name, 'sent_at', f.sent_at)
                                        order by f.created_at), '[]'::jsonb)
                from public.work_files_needed f where f.work_id = money.id))
  from money
  order by j ->> 'created_at' desc;
$$;
revoke all on function public.my_works() from public, anon;
grant execute on function public.my_works() to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.work_files_needed;
exception when others then null;   -- already added, or no realtime here
end $$;

notify pgrst, 'reload schema';
commit;

-- Result
select (select count(distinct work_id) from public.work_history) as works_with_history,
       (select count(*) from public.work_history) as history_lines,
       (select count(*) from public.work_files_needed) as files_asked;
