-- =============================================================
-- Maisarah: Phase 1, steps 1 and 2
-- Run once in the Supabase SQL Editor, BEFORE the new app version is pushed.
-- Safe to run again. It does not delete anything.
--   1. Every client request gets a reference number, a financial year, a CRM owner,
--      a reply time and the work made from it. CRM is reminded after 1 working day
--      without a reply, and the request is late after 2 (Friday and Saturday not counted).
--   2. Quotations: the client accepts or declines in the portal. A quotation changed
--      after it was sent keeps its old version.
-- =============================================================
begin;

-- 1. Requests ----------------------------------------------------
alter table public.client_requests add column if not exists ref_no text;
alter table public.client_requests add column if not exists financial_year text;
alter table public.client_requests add column if not exists owner_id uuid;
alter table public.client_requests add column if not exists replied_at timestamptz;
alter table public.client_requests add column if not exists work_id uuid;
alter table public.client_requests add column if not exists reminded_at timestamptz;
alter table public.client_requests add column if not exists late_at timestamptz;

create sequence if not exists public.client_request_no;

-- Older requests get numbers in the order they came, and no reminders about the past
do $$
declare r record;
begin
  for r in select id, created_at from public.client_requests where ref_no is null order by created_at loop
    update public.client_requests
       set ref_no = 'REQ-' || to_char(r.created_at at time zone 'Asia/Muscat', 'YYYY') || '-' || lpad(nextval('public.client_request_no')::text, 4, '0'),
           replied_at = coalesce(replied_at, handled_at),
           reminded_at = coalesce(reminded_at, now()),
           late_at = coalesce(late_at, now())
     where id = r.id;
  end loop;
end $$;
create unique index if not exists client_requests_ref_no on public.client_requests (ref_no);

create or replace function public.number_client_request()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  new.ref_no := 'REQ-' || to_char(coalesce(new.created_at, now()) at time zone 'Asia/Muscat', 'YYYY') || '-'
                || lpad(nextval('public.client_request_no')::text, 4, '0');
  return new;
end $$;
revoke all on function public.number_client_request() from public, anon, authenticated;
drop trigger if exists number_client_request on public.client_requests;
create trigger number_client_request before insert on public.client_requests
  for each row execute function public.number_client_request();

-- Staff may set these; the rest of a request is what the client sent
grant update (status, handled_by, handled_at, owner_id, replied_at, work_id) on public.client_requests to authenticated;

-- Any answer from CRM counts as a reply. A work made from the request closes it.
create or replace function public.track_client_request()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_client text;
begin
  if new.work_id is distinct from old.work_id and new.work_id is not null then
    select client_id::text into v_client from public.services where id = new.work_id;
    if v_client is null or v_client is distinct from new.client_id then
      raise exception 'This work belongs to another company · هذا العمل لشركة أخرى';
    end if;
    new.status := 'done';
    new.handled_at := coalesce(new.handled_at, now());
    new.handled_by := coalesce(new.handled_by, auth.uid());
    -- The work remembers the quotation the client accepted
    update public.services s set quotation_id = q.id
      from (select id from public.quotations where request_id = new.id and client_decision = 'accepted'
             order by client_decided_at desc limit 1) q
     where s.id = new.work_id and s.quotation_id is null;
  end if;
  if new.replied_at is null and (new.status is distinct from old.status or new.owner_id is distinct from old.owner_id
                                 or new.work_id is distinct from old.work_id) then
    new.replied_at := now();
  end if;
  return new;
end $$;
revoke all on function public.track_client_request() from public, anon, authenticated;
drop trigger if exists track_client_request on public.client_requests;
create trigger track_client_request before update on public.client_requests
  for each row execute function public.track_client_request();

-- Working days in Oman: Friday and Saturday do not count. Sent at the weekend: counted from Sunday 8:00.
create or replace function public.add_office_days(t timestamptz, n int)
returns timestamptz language plpgsql immutable set search_path = public
as $$
declare
  d timestamp := t at time zone 'Asia/Muscat';
  i int := 0;
begin
  while extract(isodow from d) in (5, 6) loop d := date_trunc('day', d) + interval '1 day 8 hours'; end loop;
  while i < n loop
    d := d + interval '1 day';
    if extract(isodow from d) not in (5, 6) then i := i + 1; end if;
  end loop;
  return d at time zone 'Asia/Muscat';
end $$;

-- The people in Client Relations
create or replace function public.crm_people()
returns setof uuid language sql stable security definer set search_path = public
as $$
  select p.id from public.profiles p
   where (p.role::text = 'crm' or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ? 'crm')
     and not exists (select 1 from public.hr_employees e where lower(e.email) = lower(p.email) and to_jsonb(e) ->> 'status' = 'inactive');
$$;
revoke all on function public.crm_people() from public, anon, authenticated;

-- Sends the reminders that are due. Runs every 30 minutes when pg_cron is on,
-- and whenever someone opens the CRM dashboard. Each reminder is sent once.
create or replace function public.remind_late_requests()
returns int language plpgsql security definer set search_path = public
as $$
declare
  r record;
  person uuid;
  late boolean;
  sent int := 0;
begin
  if auth.uid() is not null and not public.is_office_person(auth.uid()) then return 0; end if;
  for r in
    select * from public.client_requests
     where status = 'new' and replied_at is null and (reminded_at is null or late_at is null)
       and now() >= public.add_office_days(created_at, 1)
     for update skip locked
  loop
    late := now() >= public.add_office_days(r.created_at, 2);
    if not late and r.reminded_at is not null then continue; end if;
    if late and r.late_at is not null then continue; end if;
    for person in
      select distinct x from (
        select r.owner_id as x where r.owner_id is not null
        union all select public.crm_people() where r.owner_id is null or late
      ) people
    loop
      insert into public.notifications (recipient_id, user_id, title, message, type, ref_table, ref_id)
      values (person, person,
              case when late then 'Client request is late · طلب عميل متأخر' else 'Please reply to this client request today · يرجى الرد على طلب العميل اليوم' end,
              concat_ws(' · ', r.ref_no, coalesce(r.company_name, r.contact_name), r.service_name), 'general', 'client_requests', r.id);
      sent := sent + 1;
    end loop;
    update public.client_requests
       set reminded_at = coalesce(reminded_at, now()), late_at = case when late then now() else late_at end
     where id = r.id;
  end loop;
  return sent;
end $$;
revoke all on function public.remind_late_requests() from public, anon;
grant execute on function public.remind_late_requests() to authenticated;

-- The client's request, now with the financial year
drop function if exists public.send_client_request(text, text, text, text, text, text);
create or replace function public.send_client_request(
  p_kind text, p_service_id text default null, p_service_name text default null,
  p_details text default null, p_time text default null, p_phone text default null, p_year text default null)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_ref text;
  v_client text;
  v_company text;
  v_contact text;
  v_phone text := nullif(left(trim(coalesce(p_phone, '')), 30), '');
  v_service text := nullif(left(trim(coalesce(p_service_name, '')), 200), '');
  v_year text := nullif(left(trim(coalesce(p_year, '')), 20), '');
  v_assigned text;
  person uuid;
begin
  if auth.uid() is null or public.is_office_person(auth.uid()) then raise exception 'Only clients can send a request'; end if;
  if p_kind not in ('service', 'call', 'change') then raise exception 'Unknown request'; end if;
  if p_kind = 'service' and v_service is null then raise exception 'Choose a service'; end if;
  if p_kind = 'change' and trim(coalesce(p_details, '')) = '' then raise exception 'Write what changed'; end if;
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
   where user_id = auth.uid() and status = 'new' and kind = p_kind and p_kind <> 'change'   -- every change is kept
     and (p_kind = 'call' or (coalesce(service_id, service_name) = coalesce(p_service_id, v_service)
                              and coalesce(financial_year, '') = coalesce(v_year, '')))
  returning id into v_id;
  if v_id is not null then return v_id; end if;

  if (select count(*) from public.client_requests where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_requests';
  end if;

  insert into public.client_requests (user_id, client_id, company_name, contact_name, phone, kind, service_id, service_name, details, call_time, financial_year)
  values (auth.uid(), v_client, v_company, v_contact, v_phone, p_kind, p_service_id, v_service,
          nullif(left(trim(p_details), 1000), ''), case when p_kind = 'call' then coalesce(p_time, 'any') end,
          case when p_kind = 'service' then v_year end)
  returning id, ref_no into v_id, v_ref;

  begin
    for person in
      select p.id from public.profiles p where public.sees_all_clients(p.id) or p.id::text = v_assigned
    loop
      insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
      values (auth.uid(), person, person,
              case p_kind when 'call' then 'Client asks for a call' when 'change' then 'Client sent new company details' else 'Client asks for a service' end,
              concat_ws(' · ', v_ref, coalesce(v_company, v_contact), v_service, 'FY ' || v_year, v_phone), 'general', 'client_requests', v_id);
    end loop;
  exception when others then
    raise warning 'client request notice: %', sqlerrm;
  end;
  return v_id;
end $$;
revoke all on function public.send_client_request(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.send_client_request(text, text, text, text, text, text, text) to authenticated;

-- 2. Quotations --------------------------------------------------
alter table public.quotations add column if not exists request_id uuid references public.client_requests(id) on delete set null;
alter table public.quotations add column if not exists version int not null default 1;
alter table public.quotations add column if not exists client_decision text check (client_decision in ('accepted', 'rejected'));
alter table public.quotations add column if not exists client_decided_at timestamptz;
alter table public.quotations add column if not exists client_decided_by uuid;
alter table public.quotations add column if not exists client_reason text;
alter table public.quotations add column if not exists accepted_version int;
create index if not exists quotations_request on public.quotations (request_id);

create table if not exists public.quotation_versions (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  version int not null,
  snapshot jsonb not null,
  saved_at timestamptz not null default now(),
  saved_by uuid,
  unique (quotation_id, version)
);
alter table public.quotation_versions enable row level security;
drop policy if exists "sec: read" on public.quotation_versions;
create policy "sec: read" on public.quotation_versions for select to authenticated
  using ((select public.is_office_person(auth.uid())));
revoke all on public.quotation_versions from anon, authenticated;
grant select on public.quotation_versions to authenticated;

-- Engagement letters are kept in the same table; they are not shown to clients here
create or replace function public.is_engagement_letter(notes text)
returns boolean language sql immutable
as $$ select split_part(coalesce(notes, ''), E'\n##LETTER##', 1) ~* 'engagement letter' $$;

-- What the client may read of the Quotation Studio: lines, discount, papers needed and notes
create or replace function public.quote_studio(notes text)
returns jsonb language plpgsql immutable
as $$
declare s jsonb;
begin
  if position(E'\n##LETTER##' in coalesce(notes, '')) = 0 then return null; end if;
  s := (substr(notes, position(E'\n##LETTER##' in notes) + 11))::jsonb -> 'studio';
  if s is null then return null; end if;
  return jsonb_build_object(
    'items', (select jsonb_agg(jsonb_build_object('description', i ->> 'description', 'qty', i -> 'qty', 'rate', i -> 'rate'))
                from jsonb_array_elements(case when jsonb_typeof(s -> 'items') = 'array' then s -> 'items' else '[]' end) i),
    'discount', s -> 'discount',
    'docs', s -> 'docs',
    'notes', s -> 'notes',
    'show_qty', s -> 'showQty');
exception when others then
  return null;
end $$;

-- A quotation changed after it was sent keeps the old one, and the client answers again
create or replace function public.version_quotation()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(old.status::text, '') <> 'draft'
     and (to_jsonb(new) -> 'total_amount', to_jsonb(new) -> 'subtotal', to_jsonb(new) -> 'services',
          to_jsonb(new) -> 'service_details', public.quote_studio(new.notes))
         is distinct from
         (to_jsonb(old) -> 'total_amount', to_jsonb(old) -> 'subtotal', to_jsonb(old) -> 'services',
          to_jsonb(old) -> 'service_details', public.quote_studio(old.notes)) then
    insert into public.quotation_versions (quotation_id, version, snapshot, saved_by)
    values (old.id, old.version, to_jsonb(old), auth.uid())
    on conflict (quotation_id, version) do nothing;
    new.version := old.version + 1;
    new.client_decision := null;
    new.client_decided_at := null;
    new.client_decided_by := null;
    new.client_reason := null;
    if new.status::text in ('declined', 'rejected') then new.status := 'sent'; end if;
  elsif new.status::text in ('sent', 'pending') and old.status::text in ('declined', 'rejected') then
    -- reopened by CRM: the client can answer again
    new.client_decision := null;
    new.client_decided_at := null;
    new.client_decided_by := null;
    new.client_reason := null;
  end if;
  return new;
end $$;
revoke all on function public.version_quotation() from public, anon, authenticated;
drop trigger if exists version_quotation on public.quotations;
create trigger version_quotation before update on public.quotations
  for each row execute function public.version_quotation();

-- The client is told about a new or changed quotation, and the request counts as answered
create or replace function public.notify_client_quotation()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  person uuid;
  v_number text := coalesce(to_jsonb(new) ->> 'quote_number', to_jsonb(new) ->> 'quotation_number', '');
  changed boolean := tg_op = 'UPDATE' and new.version > old.version;
begin
  if new.request_id is not null then
    update public.client_requests set replied_at = coalesce(replied_at, now()) where id = new.request_id;
  end if;
  if coalesce(new.status::text, '') in ('draft', 'declined', 'rejected') or public.is_engagement_letter(new.notes) then return null; end if;
  if not (tg_op = 'INSERT' or coalesce(old.status::text, '') = 'draft' or changed) then return null; end if;
  for person in
    select distinct x from (
      select public.client_logins(new.client_id::text) as x where new.client_id is not null
      union all select r.user_id from public.client_requests r where r.id = new.request_id
    ) people where x is not null
  loop
    insert into public.notifications (recipient_id, user_id, title, message, type, ref_table, ref_id)
    values (person, person,
            case when changed then 'Your quotation was updated · تم تحديث عرض السعر' else 'New quotation for you · عرض سعر جديد لك' end,
            concat_ws(' · ', v_number, 'OMR ' || to_char(coalesce((to_jsonb(new) ->> 'total_amount')::numeric, 0), 'FM999G999G990D000')),
            'general', 'quotations', new.id);
  end loop;
  return null;
exception when others then
  raise warning 'quotation notice: %', sqlerrm;
  return null;
end $$;
revoke all on function public.notify_client_quotation() from public, anon, authenticated;
drop trigger if exists notify_client_quotation on public.quotations;
create trigger notify_client_quotation after insert or update on public.quotations
  for each row execute function public.notify_client_quotation();

-- Quotations the signed-in person may see: their company's, or made for their request
create or replace function public.my_quotation_ids()
returns setof uuid language sql stable security definer set search_path = public
as $$
  select q.id from public.quotations q
   where coalesce(q.status::text, '') <> 'draft' and not public.is_engagement_letter(q.notes)
     and (q.client_id::text = any(public.client_records_of(auth.uid()))
          or q.request_id in (select id from public.client_requests where user_id = auth.uid()));
$$;
revoke all on function public.my_quotation_ids() from public, anon, authenticated;

-- The client's service requests and quotations, for the portal
create or replace function public.my_requests()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'ref_no', r.ref_no, 'service_name', r.service_name, 'financial_year', r.financial_year,
               'status', r.status, 'created_at', r.created_at,
               'work_status', s.status, 'work_completed_at', s.completed_at)
             order by r.created_at desc)
        from public.client_requests r
        left join public.services s on s.id = r.work_id
       where (r.user_id = auth.uid() or r.client_id = any(public.client_records_of(auth.uid())))
         and r.kind = 'service'
         and (r.status = 'new' or r.created_at > now() - interval '180 days')), '[]'::jsonb),
    'quotations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', q.id, 'request_id', q.request_id,
               'number', coalesce(to_jsonb(q) ->> 'quote_number', to_jsonb(q) ->> 'quotation_number'),
               'version', q.version, 'status', q.status, 'created_at', q.created_at,
               'valid_until', to_jsonb(q) ->> 'valid_until',
               'expired', coalesce((to_jsonb(q) ->> 'valid_until')::date < (now() at time zone 'Asia/Muscat')::date, false),
               'decision', q.client_decision, 'reason', q.client_reason, 'decided_at', q.client_decided_at,
               'accepted_version', q.accepted_version,
               'services', to_jsonb(q) -> 'services', 'service_details', to_jsonb(q) ->> 'service_details',
               'subtotal', to_jsonb(q) -> 'subtotal', 'vat_amount', to_jsonb(q) -> 'vat_amount', 'total_amount', to_jsonb(q) -> 'total_amount',
               'studio', public.quote_studio(q.notes))
             order by q.created_at desc)
        from public.quotations q
       where q.id in (select public.my_quotation_ids())
         and (q.created_at > now() - interval '180 days'
              or (q.status::text in ('sent', 'pending') and q.client_decision is null))), '[]'::jsonb));
$$;
revoke all on function public.my_requests() from public, anon;
grant execute on function public.my_requests() to authenticated;

-- The client accepts or declines a quotation
create or replace function public.decide_quotation(p_id uuid, p_accept boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = public
as $$
declare
  q record;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
  v_number text;
  v_who text;
  person uuid;
begin
  if auth.uid() is null or public.is_office_person(auth.uid()) then raise exception 'Only the client can answer a quotation'; end if;
  select * into q from public.quotations where id = p_id and id in (select public.my_quotation_ids()) for update;
  if not found then raise exception 'not_found'; end if;
  if q.client_decision is not null then raise exception 'already_answered'; end if;
  if coalesce(q.status::text, '') not in ('sent', 'pending') then raise exception 'not_open'; end if;
  if (to_jsonb(q) ->> 'valid_until')::date < (now() at time zone 'Asia/Muscat')::date then raise exception 'expired'; end if;
  if not p_accept and v_reason is null then raise exception 'reason_needed'; end if;

  update public.quotations
     set client_decision = case when p_accept then 'accepted' else 'rejected' end,
         client_decided_at = now(), client_decided_by = auth.uid(), client_reason = v_reason,
         accepted_version = case when p_accept then q.version end,
         status = case when p_accept then status else 'declined' end
   where id = p_id;

  v_number := coalesce(to_jsonb(q) ->> 'quote_number', to_jsonb(q) ->> 'quotation_number', '');
  select coalesce(nullif(trim(full_name), ''), email) into v_who from public.profiles where id = auth.uid();
  begin
    for person in
      select distinct x from (
        select (to_jsonb(q) ->> 'created_by')::uuid as x
        union all select r.owner_id from public.client_requests r where r.id = q.request_id
        union all select public.crm_people()
      ) people where x is not null
    loop
      insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
      values (auth.uid(), person, person,
              case when p_accept then 'Client accepted a quotation · قبل العميل عرض السعر' else 'Client declined a quotation · رفض العميل عرض السعر' end,
              concat_ws(' · ', v_number, 'v' || q.version, coalesce(to_jsonb(q) ->> 'client_name', v_who),
                        case when p_accept then 'Press "Client accepted" in Quotations to start' else 'Reason: ' || v_reason end),
              'general', 'quotations', q.id);
    end loop;
  exception when others then
    raise warning 'quotation answer notice: %', sqlerrm;
  end;
end $$;
revoke all on function public.decide_quotation(uuid, boolean, text) from public, anon;
grant execute on function public.decide_quotation(uuid, boolean, text) to authenticated;

-- Reminders every 30 minutes. If pg_cron cannot be turned on here, they are sent
-- whenever someone opens the CRM dashboard instead.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('maisarah-request-reminders', '*/30 * * * *', 'select public.remind_late_requests()');
exception when others then
  raise notice 'Automatic reminders are off (%). They are sent when CRM opens the dashboard.', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;

-- Result
select (select count(*) from public.client_requests where ref_no is not null) as requests_numbered,
       (select count(*) from public.quotations) as quotations,
       exists (select 1 from pg_extension where extname = 'pg_cron') as automatic_reminders;
