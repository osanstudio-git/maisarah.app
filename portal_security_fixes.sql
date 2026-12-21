-- =============================================================
-- Maisarah: security fixes before the client portal pilot
-- Run once in the Supabase SQL Editor, AFTER the new app version is live.
-- Safe to run again. It does not delete any record.
-- If business_club_phase1.sql or fix_client_portal.sql is ever run again,
-- run this file again after it.
--   1. Services list: only the manager and department heads can change it
--   2. WhatsApp enquiries: only staff read them, and new ones are limited in size
--   3. CV files are private
--   4. Online meeting links: only staff and people who booked
--   5. A work is completed, and its files are shared, only after approval
--   6. Clients cannot send notices to other people
--   7. Business Club members receive notices and see the services list
--   8. A login is never joined to a company only because the email is the same
-- =============================================================
begin;

-- 1 and 7. Services list ---------------------------------------
alter table public.services_catalog enable row level security;
drop policy if exists "Staff manage services catalog" on public.services_catalog;
drop policy if exists club_only_blocked on public.services_catalog;
drop policy if exists "sec: read" on public.services_catalog;
drop policy if exists "sec: write" on public.services_catalog;
create policy "sec: read" on public.services_catalog for select to anon, authenticated
  using (is_active is true or (select public.is_office_person(auth.uid())));
create policy "sec: write" on public.services_catalog for all to authenticated
  using ((select public.has_portal(array['manager','department_head'])))
  with check ((select public.has_portal(array['manager','department_head'])));

-- 2. WhatsApp enquiries ----------------------------------------
alter table public.lead_activity_logs enable row level security;
drop policy if exists "Public insert activity logs" on public.lead_activity_logs;
drop policy if exists "Staff read activity logs" on public.lead_activity_logs;
drop policy if exists "sec: read" on public.lead_activity_logs;
drop policy if exists "sec: add" on public.lead_activity_logs;
create policy "sec: read" on public.lead_activity_logs for select to authenticated
  using ((select public.is_office_person(auth.uid())));
-- Visitors press the WhatsApp button without signing in, so adding stays open, within limits
create policy "sec: add" on public.lead_activity_logs for insert to anon, authenticated
  with check (
    event_type::text in ('whatsapp_ops_click', 'whatsapp_presales_click')
    and length(coalesce(source_url, '')) <= 2000
    and length(coalesce(metadata::text, '')) <= 8000
    and length(concat(utm_source, utm_medium, utm_campaign, utm_content, routed_to_phone, routed_to_role)) <= 1000
    and (lead_id is null or public.is_office_person(auth.uid()))
    and (client_id is null or public.is_office_person(auth.uid())
         or client_id::text = any(public.client_records_of(auth.uid()))));

-- 3. CV files --------------------------------------------------
update storage.buckets set public = false where id = 'resumes';
drop policy if exists "sec: resumes read" on storage.objects;
create policy "sec: resumes read" on storage.objects for select to authenticated
  using (bucket_id = 'resumes' and public.has_portal(array['manager','hr','department_head']));

-- 4. Online meeting links --------------------------------------
-- The column stays, but the app reads it only through the function below.
-- A column added to club_events later needs this block again.
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into cols from information_schema.columns
   where table_schema = 'public' and table_name = 'club_events' and column_name <> 'meeting_url';
  execute 'revoke select on public.club_events from authenticated';
  execute 'revoke select (meeting_url) on public.club_events from authenticated, anon';
  execute format('grant select (%s) on public.club_events to authenticated', cols);
end $$;

create or replace function public.club_meeting_links()
returns table (event_id uuid, meeting_url text)
language sql stable security definer set search_path = public
as $$
  select e.id, e.meeting_url from public.club_events e
   where coalesce(e.meeting_url, '') <> ''
     and (public.is_office_person(auth.uid())
          or exists (select 1 from public.club_event_registrations r
                       join public.business_club_members m on m.id = r.member_id
                      where r.event_id = e.id and r.status <> 'cancelled'
                        and m.user_id = auth.uid() and m.status = 'active'));
$$;
revoke all on function public.club_meeting_links() from public, anon;
grant execute on function public.club_meeting_links() to authenticated;

-- 5. Approval before a work is completed ------------------------
-- The same department rules as the app (src/utils/assignWork.ts)
create or replace function public.service_department(raw text)
returns text language plpgsql immutable set search_path = public
as $$
declare
  word text := regexp_replace(lower(trim(coalesce(raw, ''))), '[[:space:]&-]+', '_', 'g');
  low  text := lower(coalesce(raw, ''));
begin
  if word = '' then return ''; end if;
  if word in ('accounting','bookkeeping','accounts','finance') then return 'bookkeeping'; end if;
  if word in ('tax_vat','vat','tax','value_added_tax') then return 'tax_vat'; end if;
  if word in ('income_tax','corporate_tax','direct_tax') then return 'income_tax'; end if;
  if word in ('audit','auditing','statutory_audit') then return 'audit'; end if;
  if word in ('consultancy','advisory','business_advisory','consulting') then return 'consultancy'; end if;
  if word in ('liquidation','liquidation_legal','legal','closure') then return 'liquidation'; end if;
  if low like '%income%' then return 'income_tax'; end if;
  if low like '%vat%' or low like '%tax%' then return 'tax_vat'; end if;
  if low like '%book%' or low like '%account%' or low like '%ledger%' then return 'bookkeeping'; end if;
  if low like '%audit%' then return 'audit'; end if;
  if low like '%advis%' or low like '%consult%' then return 'consultancy'; end if;
  if low like '%liquid%' or low like '%legal%' then return 'liquidation'; end if;
  return '';
end $$;

-- Department of a work: the one its service belongs to, else the one saved on the work.
-- The list is the one in src/config/departments.ts; services added by staff are in custom_services.
create or replace function public.work_department(p_title text, p_department text)
returns text language plpgsql stable security definer set search_path = public
as $$
declare
  key text := regexp_replace(lower(regexp_replace(coalesce(p_title, ''), ' \(Q[1-4] [0-9]{4}\)$', '')), '[^[:alnum:]]+', '', 'g');
  found_in text;
begin
  if key <> '' then
    select v.dept into found_in from (values
      ('tax_vat', 'VAT registration'), ('tax_vat', 'VAT filing'), ('tax_vat', 'VAT zero filing'), ('tax_vat', 'VAT consultancy'),
      ('tax_vat', 'VAT cancellation'), ('tax_vat', 'Tax certificate'), ('tax_vat', 'Renew tax certificate'),
      ('tax_vat', 'Tax objection'), ('tax_vat', 'Tax exemption'),
      ('income_tax', 'Income tax filing'), ('income_tax', 'Income tax zero filing'), ('income_tax', 'Tax card renewal'),
      ('income_tax', 'Profit & loss preparation'), ('income_tax', 'Tax calculation'), ('income_tax', 'Financial statements for tax'),
      ('bookkeeping', 'Monthly bookkeeping'), ('bookkeeping', 'Monthly reconciliation'), ('bookkeeping', 'Financial statement preparation'),
      ('bookkeeping', 'Financial reports (merge)'), ('bookkeeping', 'Net wealth certificate'), ('bookkeeping', 'Accounting consultancy'),
      ('audit', 'Statutory audit'), ('audit', 'Internal audit'), ('audit', 'Management audit'), ('audit', 'Financial report audit'),
      ('audit', 'Tax audit'), ('audit', 'Bank audit'), ('audit', 'Fraud audit'), ('audit', 'KSA audit'), ('audit', 'Audit consultancy'),
      ('consultancy', 'Feasibility study'), ('consultancy', 'Business plan'), ('consultancy', 'Market survey'),
      ('consultancy', 'Industry research'), ('consultancy', 'Financial modelling'), ('consultancy', 'Business consultancy'),
      ('consultancy', 'CR registration / company formation'), ('consultancy', 'Wealth & investment advisory'),
      ('liquidation', 'Business liquidation'), ('liquidation', 'CR cancellation'),
      ('liquidation', 'Tax clearance certificate'), ('liquidation', 'Ministry approvals')) as v(dept, name)
     where regexp_replace(lower(v.name), '[^[:alnum:]]+', '', 'g') = key limit 1;
    if found_in is null then
      select nullif(public.service_department(c.department_id::text), '') into found_in from public.custom_services c
       where regexp_replace(lower(c.name), '[^[:alnum:]]+', '', 'g') = key limit 1;
    end if;
  end if;
  return coalesce(found_in, public.service_department(p_department));
end $$;

-- The active heads of a department
create or replace function public.department_heads(wanted text)
returns uuid[] language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(person.id), '{}') from (
    select p.id, to_jsonb(p) as j, h.j as hr
      from public.profiles p
      left join lateral (select to_jsonb(e) as j from public.hr_employees e where lower(e.email) = lower(p.email) limit 1) h on true
     where p.role::text <> 'client'
       and (p.role::text = 'department_head' or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ? 'department_head')
       and coalesce(h.j ->> 'status', '') <> 'inactive'
  ) person
  cross join lateral (
    select array(select d from (select public.service_department(x) as d
      from jsonb_array_elements_text(case when jsonb_typeof(person.j -> 'head_of') = 'array' then person.j -> 'head_of' else '[]'::jsonb end) x) s where d <> '') as list
  ) saved
  cross join lateral (
    -- Nothing saved: the head of the main department, or of the first other one
    select coalesce(
      nullif(public.service_department(coalesce(nullif(person.j ->> 'department_id', ''), nullif(person.j ->> 'department', ''),
                                                nullif(person.hr ->> 'dept', ''), person.hr ->> 'department_id')), ''),
      (select public.service_department(x) from jsonb_array_elements_text(
         case when jsonb_typeof(person.j -> 'extra_departments') = 'array' then person.j -> 'extra_departments' else '[]'::jsonb end) x
        where public.service_department(x) <> '' limit 1)) as dept
  ) main
  where wanted <> '' and (case when cardinality(saved.list) > 0 then wanted = any(saved.list) else wanted = main.dept end);
$$;

-- May the signed-in person approve this work? The head of the department, but not for
-- the head's own work: that needs another head or the manager. A department with no head
-- has nobody to approve, so its employees complete their own works, as before.
create or replace function public.can_approve_work(p_title text, p_department text, p_employee uuid)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare heads uuid[];
begin
  if auth.uid() is null then return true; end if;   -- server functions and the SQL editor
  if public.has_portal(array['manager']) then return true; end if;
  heads := public.department_heads(public.work_department(p_title, p_department));
  if cardinality(heads) = 0 then return true; end if;
  return auth.uid() = any(heads) and auth.uid() is distinct from p_employee;
end $$;
revoke all on function public.service_department(text), public.work_department(text, text),
  public.department_heads(text), public.can_approve_work(text, text, uuid) from public, anon, authenticated;

create or replace function public.guard_work_completion()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- The work as it was saved before, so it cannot be moved and completed in one step
  if new.status::text = 'completed' and old.status::text is distinct from 'completed'
     and not public.can_approve_work(old.title, old.department_id::text, old.employee_id) then
    raise exception 'This work must be approved first. Send it for review. · يجب اعتماد هذا العمل أولاً. أرسله للمراجعة.';
  end if;
  return new;
end $$;
revoke all on function public.guard_work_completion() from public, anon, authenticated;
drop trigger if exists guard_work_completion on public.services;
create trigger guard_work_completion before update of status on public.services
  for each row execute function public.guard_work_completion();

-- Files of a work reach the client only after the work is completed, or when the approver shares them
create or replace function public.guard_file_sharing()
returns trigger language plpgsql security definer set search_path = public
as $$
declare work record;
begin
  if not new.shared or new.path not like 'jobs/%' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.shared then return new; end if;
  end if;
  select s.title, s.department_id::text as department, s.employee_id, s.status::text as status into work
    from public.services s where s.id::text = split_part(new.path, '/', 2);
  if found and work.status <> 'completed'
     and not public.can_approve_work(work.title, work.department, work.employee_id) then
    raise exception 'The client can see this file after the work is approved. · يمكن للعميل رؤية هذا الملف بعد اعتماد العمل.';
  end if;
  return new;
end $$;
revoke all on function public.guard_file_sharing() from public, anon, authenticated;
drop trigger if exists guard_file_sharing on public.document_files;
create trigger guard_file_sharing before insert or update on public.document_files
  for each row execute function public.guard_file_sharing();

-- 6 and 7. Notices ---------------------------------------------
-- Notices about a client's own action are sent by database functions, which this rule does not stop
drop policy if exists "sec: office sends" on public.notifications;
create policy "sec: office sends" on public.notifications as restrictive for insert to public
  with check ((select public.is_office_person(auth.uid())));
drop policy if exists club_only_blocked on public.notifications;

-- 8. Joining the club ------------------------------------------
create or replace function public.club_join_me()
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_email text;
  v_name  text;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then raise exception 'Please sign in first'; end if;
  perform public.ensure_client_profile();

  if exists (select 1 from public.business_club_members where user_id = auth.uid() or lower(email) = v_email) then
    perform public.club_claim_membership();
    return;
  end if;
  select full_name into v_name from public.profiles where id = auth.uid();

  insert into public.business_club_members (
    user_id, client_id, membership_number, full_name, email, member_tier, loyalty_points,
    referral_code, qr_code_token, status, consent_at
  ) values (
    auth.uid(),
    -- only a company the office gave to this login, never one that just has the same email
    (select id from public.clients c where to_jsonb(c) ->> 'portal_user_id' = auth.uid()::text limit 1),
    public.new_club_number(), coalesce(nullif(v_name, ''), split_part(v_email, '@', 1)), v_email,
    'community', 100, 'MBC-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
    gen_random_uuid()::text, 'active', now()
  );
end $$;
revoke all on function public.club_join_me() from public, anon;
grant execute on function public.club_join_me() to authenticated;

notify pgrst, 'reload schema';
commit;

-- Result: the heads the database found for each department.
-- "no head" means the employees of that department complete their own works.
select d as department,
       coalesce((select string_agg(coalesce(p.full_name, p.email), ', ') from public.profiles p
                  where p.id = any(public.department_heads(d))), 'no head') as approved_by
from unnest(array['tax_vat','income_tax','bookkeeping','audit','consultancy','liquidation']) d;
