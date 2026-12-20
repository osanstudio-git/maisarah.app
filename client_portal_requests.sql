-- =============================================================
-- Maisarah: client portal, step 3
-- Run once in the Supabase SQL Editor, before the new app version is used.
-- Safe to run again. It does not delete anything.
--   1. "What we need from you": staff choose what the client sees while a work waits.
--      Notes written before stay private.
--   2. Client payments show what is left to pay, from the Sales Register
--   3. Service and call requests from clients, for Client Relations (CRM)
-- =============================================================
begin;

-- 1. Waiting for the client ------------------------------------
alter table public.services add column if not exists wait_reason text;
alter table public.services add column if not exists wait_note   text;
alter table public.services add column if not exists wait_since  timestamptz;
alter table public.services add column if not exists wait_days   integer not null default 0;
-- Empty (null) = the client sees nothing. Any text, even '' = the client sees the reason
alter table public.services add column if not exists wait_client_note text;
alter table public.services add column if not exists wait_answered_at timestamptz;

alter table public.notifications add column if not exists ref_id uuid;
alter table public.notifications add column if not exists ref_table text;

-- A notice on the client's bell when something is needed
create or replace function public.notify_client_need()
returns trigger language plpgsql security definer set search_path = public
as $$
declare person uuid;
begin
  if new.wait_since is null or new.wait_client_note is null
     or (new.wait_since is not distinct from old.wait_since and new.wait_client_note is not distinct from old.wait_client_note) then
    return null;
  end if;
  for person in select public.client_logins(new.client_id::text) loop
    insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
    values (auth.uid(), person, person, 'We need something from you · نحتاج شيئاً منك',
            concat_ws(': ', new.title, nullif(new.wait_client_note, '')), 'general', 'services', new.id);
  end loop;
  return null;
exception when others then
  -- A notice must never stop the work from being saved
  raise warning 'client need notice: %', sqlerrm;
  return null;
end $$;
revoke all on function public.notify_client_need() from public, anon, authenticated;

drop trigger if exists notify_client_need on public.services;
create trigger notify_client_need after update of wait_since, wait_client_note on public.services
  for each row execute function public.notify_client_need();

-- The client answers: the answer goes to the chat, and the work shows "Client answered".
-- The employee still decides when the work continues.
create or replace function public.answer_work_need(p_work text, p_text text default '', p_files text[] default '{}')
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_client text;
  v_title  text;
  v_body   text := left(trim(coalesce(p_text, '')), 2000);
  v_files  text := (select string_agg('📎 ' || left(f, 200), E'\n') from unnest(p_files[1:10]) f);
begin
  if v_body = '' and v_files is null then raise exception 'Write an answer or add a file'; end if;
  select s.client_id::text, s.title into v_client, v_title from public.services s
   where s.id::text = p_work
     and (s.client_id::text = auth.uid()::text or s.client_id::text = any(public.client_records_of(auth.uid())))
     and s.wait_since is not null and s.wait_client_note is not null
   for update;
  if v_client is null then raise exception 'Nothing is needed for this work any more'; end if;

  insert into public.messages (content, sender_id, client_id, is_from_client)
  values (concat_ws(E'\n', '▸ ' || v_title, nullif(v_body, ''), v_files), auth.uid(), v_client::uuid, true);
  update public.services set wait_answered_at = now() where id::text = p_work;
end $$;
revoke all on function public.answer_work_need(text, text, text[]) from public, anon;
grant execute on function public.answer_work_need(text, text, text[]) to authenticated;

-- 2. The client's works, with what is needed and what is left to pay ------
-- Same money rules as the Sales Register pages. A work with no register line has no
-- "left to pay": the app then shows only the fee and the status saved on the work.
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
                              'since', j ->> 'wait_since', 'answered_at', j ->> 'wait_answered_at') end)
  from money
  order by j ->> 'created_at' desc;
$$;
revoke all on function public.my_works() from public, anon;
grant execute on function public.my_works() to authenticated;

-- 3. Requests from clients -------------------------------------
create table if not exists public.client_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  client_id text,            -- empty for a Business Club member who is not a client yet
  company_name text,
  contact_name text,
  phone text,
  kind text not null check (kind in ('service', 'call')),
  service_id text,
  service_name text,
  details text,
  call_time text check (call_time in ('any', 'morning', 'afternoon')),
  status text not null default 'new' check (status in ('new', 'done')),
  handled_by uuid,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists client_requests_status on public.client_requests (status, created_at desc);
create index if not exists client_requests_user on public.client_requests (user_id);
alter table public.client_requests enable row level security;

drop policy if exists "sec: read" on public.client_requests;
drop policy if exists "sec: handle" on public.client_requests;
create policy "sec: read" on public.client_requests for select to authenticated
  using (user_id = auth.uid() or public.sees_all_clients(auth.uid()));
create policy "sec: handle" on public.client_requests for update to authenticated
  using (public.sees_all_clients(auth.uid())) with check (public.sees_all_clients(auth.uid()));
-- Requests are added only by the function below, and staff can only mark them
revoke all on public.client_requests from anon, authenticated;
grant select on public.client_requests to authenticated;
grant update (status, handled_by, handled_at) on public.client_requests to authenticated;

create or replace function public.send_client_request(
  p_kind text, p_service_id text default null, p_service_name text default null,
  p_details text default null, p_time text default null, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_client text;
  v_company text;
  v_contact text;
  v_phone text := nullif(left(trim(coalesce(p_phone, '')), 30), '');
  v_service text := nullif(left(trim(coalesce(p_service_name, '')), 200), '');
  v_assigned text;
  person uuid;
begin
  if auth.uid() is null or public.is_office_person(auth.uid()) then raise exception 'Only clients can send a request'; end if;
  if p_kind not in ('service', 'call') then raise exception 'Unknown request'; end if;
  if p_kind = 'service' and v_service is null then raise exception 'Choose a service'; end if;
  -- Two quick taps must not make two requests
  perform pg_advisory_xact_lock(hashtext('client_request' || auth.uid()::text));

  v_client := (public.client_records_of(auth.uid()))[1];
  select to_jsonb(c) ->> 'company_name', to_jsonb(c) ->> 'assigned_employee_id', coalesce(v_phone, nullif(to_jsonb(c) ->> 'phone', ''))
    into v_company, v_assigned, v_phone from public.clients c where c.id::text = v_client;
  if v_client is null then v_phone := nullif(left(trim(coalesce(p_phone, '')), 30), ''); end if;
  select nullif(trim(p.full_name), ''), coalesce(v_phone, nullif(to_jsonb(p) ->> 'phone', ''))
    into v_contact, v_phone from public.profiles p where p.id = auth.uid();
  select coalesce(v_company, nullif(to_jsonb(m) ->> 'company_name', '')), coalesce(v_contact, to_jsonb(m) ->> 'full_name'),
         coalesce(v_phone, nullif(to_jsonb(m) ->> 'phone', ''))
    into v_company, v_contact, v_phone
    from (select 1) one left join public.business_club_members m on m.user_id = auth.uid() limit 1;
  if p_kind = 'call' and v_phone is null then raise exception 'phone_needed'; end if;

  -- Still waiting: the same request is brought up to date instead of being sent again
  update public.client_requests
     set details = coalesce(nullif(left(trim(p_details), 1000), ''), details),
         call_time = coalesce(p_time, call_time), phone = coalesce(v_phone, phone)
   where user_id = auth.uid() and status = 'new' and kind = p_kind
     and (p_kind = 'call' or coalesce(service_id, service_name) = coalesce(p_service_id, v_service))
  returning id into v_id;
  if v_id is not null then return v_id; end if;

  if (select count(*) from public.client_requests where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_requests';
  end if;

  insert into public.client_requests (user_id, client_id, company_name, contact_name, phone, kind, service_id, service_name, details, call_time)
  values (auth.uid(), v_client, v_company, v_contact, v_phone, p_kind, p_service_id, v_service,
          nullif(left(trim(p_details), 1000), ''), case when p_kind = 'call' then coalesce(p_time, 'any') end)
  returning id into v_id;

  begin
    for person in
      select p.id from public.profiles p where public.sees_all_clients(p.id) or p.id::text = v_assigned
    loop
      insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
      values (auth.uid(), person, person,
              case p_kind when 'call' then 'Client asks for a call' else 'Client asks for a service' end,
              concat_ws(' · ', coalesce(v_company, v_contact), v_service, v_phone), 'general', 'client_requests', v_id);
    end loop;
  exception when others then
    raise warning 'client request notice: %', sqlerrm;
  end;
  return v_id;
end $$;
revoke all on function public.send_client_request(text, text, text, text, text, text) from public, anon;
grant execute on function public.send_client_request(text, text, text, text, text, text) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.client_requests;
exception when others then null;   -- already added
end $$;

notify pgrst, 'reload schema';
commit;

-- Result: how many works clients will see without an amount, because no sale is linked to them
select count(*) filter (where d.service_id is not null) as works_with_exact_balance,
       count(*) filter (where d.service_id is null)     as works_without_register_line
from public.services s
left join (select distinct service_id from public.dsr_entries where service_id is not null) d on d.service_id = s.id
where coalesce(s.status::text, '') <> 'cancelled';
