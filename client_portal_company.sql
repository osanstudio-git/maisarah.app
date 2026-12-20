-- =============================================================
-- Maisarah: client portal, step 4
-- Run once in the Supabase SQL Editor, after client_portal_requests.sql.
-- Safe to run again. It does not delete anything.
--   1. Notices for the client: work started, work completed, file shared
--   2. "My company": details and official papers with their expiry dates
--   3. Clients can send a change of their company details (to the CRM list)
--   4. Clients can rate a completed work
-- If client_portal_requests.sql is ever run again, run this file again after it.
-- =============================================================
begin;

-- 1. Notices ---------------------------------------------------
create or replace function public.notify_client_work()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  person uuid;
  heading text;
begin
  heading := case
    when new.status::text = 'completed' and old.status::text is distinct from 'completed' then 'Work completed · اكتمل العمل'
    when new.status::text = 'ongoing' and old.status::text = 'pending' then 'Work started · بدأ العمل'
  end;
  if heading is null then return null; end if;
  for person in select public.client_logins(new.client_id::text) loop
    insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
    values (auth.uid(), person, person, heading, new.title, 'general', 'services', new.id);
  end loop;
  return null;
exception when others then
  -- A notice must never stop the work from being saved
  raise warning 'client work notice: %', sqlerrm;
  return null;
end $$;
revoke all on function public.notify_client_work() from public, anon, authenticated;
drop trigger if exists notify_client_work on public.services;
create trigger notify_client_work after update of status on public.services
  for each row execute function public.notify_client_work();

create or replace function public.notify_client_file()
returns trigger language plpgsql security definer set search_path = public
as $$
declare person uuid;
begin
  if not new.shared then return null; end if;
  if tg_op = 'UPDATE' then
    if old.shared then return null; end if;
  end if;
  for person in select public.client_logins(new.client_id) loop
    continue when person = new.uploaded_by;
    insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table)
    values (auth.uid(), person, person, 'New document from Maisarah · مستند جديد من ميسرة', new.file_name, 'general', 'document_files');
  end loop;
  return null;
exception when others then
  raise warning 'client file notice: %', sqlerrm;
  return null;
end $$;
revoke all on function public.notify_client_file() from public, anon, authenticated;
drop trigger if exists notify_client_file on public.document_files;
create trigger notify_client_file after insert or update of shared on public.document_files
  for each row execute function public.notify_client_file();

-- 2. The client's own company ----------------------------------
-- Only these fields leave the office. A paper added by hand, and any file, is
-- returned only when staff shared that file with the client.
create or replace function public.my_company()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'company_name', j ->> 'company_name',
    'cr_number',    j ->> 'cr_number',
    'vat_number',   j ->> 'vat_number',
    'tax_number',   j ->> 'tax_number',
    'contact',      coalesce(nullif(j ->> 'contact_person', ''), j ->> 'representative_name'),
    'phone',        j ->> 'phone',
    'email',        j ->> 'email',
    'address',      j ->> 'address',
    'papers', coalesce((
      select jsonb_agg(jsonb_build_object('key', d ->> 'key', 'title', d ->> 'title', 'expires_on', nullif(d ->> 'expires_on', ''),
                                          'path', f.path) order by n)
        from jsonb_array_elements(case when jsonb_typeof(j -> 'common_documents') = 'array' then j -> 'common_documents' else '[]'::jsonb end)
             with ordinality as list(d, n)
        left join public.document_files f on f.path = nullif(d ->> 'file_path', '') and f.shared
       where d ->> 'key' in ('cr_doc', 'chamber_doc', 'vat_cert', 'tax_card', 'articles_assoc') or f.path is not null
    ), '[]'::jsonb))
  from (select to_jsonb(c) as j from public.clients c
         where c.id::text = (public.client_records_of(auth.uid()))[1]) mine;
$$;
revoke all on function public.my_company() from public, anon;
grant execute on function public.my_company() to authenticated;

-- 3. A change of company details goes to the same CRM list ------
alter table public.client_requests drop constraint if exists client_requests_kind_check;
alter table public.client_requests add constraint client_requests_kind_check check (kind in ('service', 'call', 'change'));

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
              case p_kind when 'call' then 'Client asks for a call' when 'change' then 'Client sent new company details' else 'Client asks for a service' end,
              concat_ws(' · ', coalesce(v_company, v_contact), v_service, v_phone), 'general', 'client_requests', v_id);
    end loop;
  exception when others then
    raise warning 'client request notice: %', sqlerrm;
  end;
  return v_id;
end $$;
revoke all on function public.send_client_request(text, text, text, text, text, text) from public, anon;
grant execute on function public.send_client_request(text, text, text, text, text, text) to authenticated;

-- 4. Ratings ----------------------------------------------------
create table if not exists public.work_feedback (
  service_id uuid primary key references public.services(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  user_id uuid not null,
  rating int not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);
create index if not exists work_feedback_time on public.work_feedback (created_at desc);
create index if not exists work_feedback_client on public.work_feedback (client_id);
alter table public.work_feedback enable row level security;
drop policy if exists "sec: read" on public.work_feedback;
create policy "sec: read" on public.work_feedback for select to authenticated
  using (public.sees_all_clients(auth.uid()) or client_id::text = any(public.client_records_of(auth.uid())));
-- Ratings are written only by the function below; nobody in the office can change one
revoke all on public.work_feedback from anon, authenticated;
grant select on public.work_feedback to authenticated;

create or replace function public.rate_work(p_work text, p_rating int, p_comment text default '')
returns void language plpgsql security definer set search_path = public
as $$
declare
  work record;
  v_before int;
  v_comment text := nullif(left(trim(coalesce(p_comment, '')), 1000), '');
  person uuid;
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars'; end if;
  select s.id, s.client_id, s.title into work from public.services s
   where s.id::text = p_work and s.status::text = 'completed'
     and s.client_id::text = any(public.client_records_of(auth.uid()))
   for update;
  if work.id is null then raise exception 'This work cannot be rated'; end if;

  select rating into v_before from public.work_feedback where service_id = work.id;
  insert into public.work_feedback (service_id, client_id, user_id, rating, comment)
  values (work.id, work.client_id, auth.uid(), p_rating, v_comment)
  on conflict (service_id) do update set rating = excluded.rating, comment = excluded.comment, user_id = excluded.user_id;

  -- The first rating, or one that became low
  if v_before is null or (p_rating <= 2 and v_before > 2) then
    begin
      for person in select p.id from public.profiles p where public.sees_all_clients(p.id) loop
        insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
        values (auth.uid(), person, person, 'Client rating: ' || p_rating || ' / 5',
                concat_ws(' · ', (select to_jsonb(c) ->> 'company_name' from public.clients c where c.id = work.client_id), work.title, v_comment),
                'general', 'work_feedback', work.id);
      end loop;
    exception when others then
      raise warning 'rating notice: %', sqlerrm;
    end;
  end if;
end $$;
revoke all on function public.rate_work(text, int, text) from public, anon;
grant execute on function public.rate_work(text, int, text) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Result: official papers saved for clients, and how many have an expiry date.
-- Only papers with a date can remind the client.
select count(*) as papers_saved,
       count(*) filter (where coalesce(d ->> 'expires_on', '') <> '') as papers_with_expiry_date
from public.clients c
cross join lateral jsonb_array_elements(case when jsonb_typeof(c.common_documents) = 'array' then c.common_documents else '[]'::jsonb end) d;
