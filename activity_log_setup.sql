-- ============================================================
-- Activity Log: the database itself records who added, changed or
-- deleted something. Run once in the Supabase SQL Editor.
-- Safe to run again. It does not change or delete your data.
-- Older entries in the log are kept.
-- ============================================================

begin;

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_name text, description_en text, description_ar text
);
alter table public.activity_log add column if not exists area text;
alter table public.activity_log add column if not exists actor_id uuid;
alter table public.activity_log add column if not exists record_table text;
alter table public.activity_log add column if not exists record_id text;
create index if not exists activity_log_created_at on public.activity_log (created_at desc);

-- Only the database writes the log, and only the manager reads it
alter table public.activity_log enable row level security;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = 'activity_log' loop
    execute format('drop policy %I on public.activity_log', r.policyname);
  end loop;
end $$;
revoke insert, update, delete on public.activity_log from anon, authenticated;
grant select on public.activity_log to authenticated;
create policy "sec: read" on public.activity_log for select to authenticated using (
  exists (select 1 from public.profiles p where p.id = auth.uid()
          and (p.role::text = 'manager' or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ? 'manager'))
);

-- A person's name from either a login id or an HR record id
create or replace function public.log_person(who text)
returns text language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select nullif(to_jsonb(h) ->> 'full_name', '') from public.hr_employees h where h.id::text = who),
    (select coalesce(nullif(to_jsonb(p) ->> 'full_name', ''), to_jsonb(p) ->> 'email') from public.profiles p where p.id::text = who),
    '?');
$$;

create or replace function public.log_change()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  r jsonb;                       -- the record being described
  area text; en text; ar text; name text := ''; more_en text := ''; more_ar text := '';
  actor uuid := auth.uid();
  actor_name text;
  -- Columns that change by themselves and mean nothing to the manager
  skip text[] := array['updated_at','last_seen','last_seen_at','last_sign_in_at','synced_at','fcm_token','avatar_url'];
begin
  r := case when tg_op = 'DELETE' then o else n end;
  if tg_op = 'UPDATE' and (n - skip) = (o - skip) then return new; end if;

  case tg_table_name
    when 'services' then
      area := 'jobs'; en := 'Job'; ar := 'عمل';
      name := concat_ws(' — ', r ->> 'title', (select c.company_name from public.clients c where c.id::text = r ->> 'client_id'));
      if tg_op = 'UPDATE' and n ->> 'status' is distinct from o ->> 'status' then
        more_en := 'status: ' || replace(coalesce(n ->> 'status', '-'), '_', ' ');
        more_ar := 'الحالة: ' || case n ->> 'status' when 'pending' then 'لم يبدأ' when 'ongoing' then 'قيد التنفيذ' when 'under_review' then 'قيد المراجعة'
          when 'delayed' then 'متأخر' when 'completed' then 'مكتمل' when 'cancelled' then 'ملغى' else coalesce(n ->> 'status', '-') end;
      elsif tg_op = 'UPDATE' and n ->> 'employee_id' is distinct from o ->> 'employee_id' then
        more_en := 'given to ' || public.log_person(n ->> 'employee_id');
        more_ar := 'أسند إلى ' || public.log_person(n ->> 'employee_id');
      end if;
    when 'dsr_entries' then
      area := 'sales'; en := 'Sale'; ar := 'عملية بيع';
      name := concat_ws(' — ', r ->> 'company_name', coalesce(r ->> 'service_name', r ->> 'service'));
      more_en := concat_ws(', ', 'OMR ' || (r ->> 'amount'), r ->> 'status'); more_ar := more_en;
    when 'invoices' then
      area := 'sales'; en := 'Invoice'; ar := 'فاتورة';
      name := concat_ws(' — ', r ->> 'invoice_number', (select c.company_name from public.clients c where c.id::text = r ->> 'client_id'));
      more_en := concat_ws(', ', 'OMR ' || coalesce(r ->> 'total_amount', r ->> 'amount'), r ->> 'status'); more_ar := more_en;
    when 'receipts' then
      area := 'sales'; en := 'Receipt'; ar := 'إيصال';
      name := concat_ws(' — ', coalesce(r ->> 'receipt_number', r ->> 'voucher_no'), (select c.company_name from public.clients c where c.id::text = r ->> 'client_id'));
      more_en := coalesce('OMR ' || (r ->> 'amount'), ''); more_ar := more_en;
    when 'quotations' then
      area := 'sales'; en := 'Quotation'; ar := 'عرض سعر';
      name := concat_ws(' — ', coalesce(r ->> 'quotation_number', r ->> 'quote_number'), coalesce(r ->> 'client_name', r ->> 'company_name'));
      more_en := concat_ws(', ', 'OMR ' || (r ->> 'total_amount'), r ->> 'status'); more_ar := more_en;
    when 'clients' then
      area := 'clients'; en := 'Client'; ar := 'عميل';
      name := coalesce(r ->> 'company_name', r ->> 'full_name', '');
      if tg_op = 'UPDATE' and n ->> 'is_archived' is distinct from o ->> 'is_archived' then
        more_en := case when n ->> 'is_archived' = 'true' then 'archived' else 'restored' end;
        more_ar := case when n ->> 'is_archived' = 'true' then 'تمت الأرشفة' else 'تمت الاستعادة' end;
      end if;
    when 'crm_leads' then
      area := 'clients'; en := 'Lead'; ar := 'عميل محتمل';
      name := coalesce(r ->> 'company_name', r ->> 'contact_name', r ->> 'full_name', '');
      if tg_op = 'UPDATE' then
        -- Notes and follow-ups change all the time: only a new stage is recorded
        if n ->> 'status' is not distinct from o ->> 'status' then return new; end if;
        more_en := 'stage: ' || coalesce(n ->> 'status', '-'); more_ar := 'المرحلة: ' || coalesce(n ->> 'status', '-');
      end if;
    when 'hr_leave_requests' then
      area := 'hr'; en := 'Leave request'; ar := 'طلب إجازة';
      name := public.log_person(r ->> 'employee_id');
      more_en := concat_ws(' to ', r ->> 'start_date', r ->> 'end_date'); more_ar := concat_ws(' إلى ', r ->> 'start_date', r ->> 'end_date');
      if tg_op = 'UPDATE' then
        if n ->> 'manager_approval' is distinct from o ->> 'manager_approval' then
          more_en := more_en || ', manager: ' || coalesce(n ->> 'manager_approval', '-'); more_ar := more_ar || '، المدير: ' || coalesce(n ->> 'manager_approval', '-');
        end if;
        if n ->> 'hr_approval' is distinct from o ->> 'hr_approval' then
          more_en := more_en || ', HR: ' || coalesce(n ->> 'hr_approval', '-'); more_ar := more_ar || '، الموارد البشرية: ' || coalesce(n ->> 'hr_approval', '-');
        end if;
      end if;
    when 'hr_requests' then
      area := 'hr'; en := 'Staff request'; ar := 'طلب موظف';
      name := public.log_person(r ->> 'employee_id');
      more_en := concat_ws(', ', coalesce(r ->> 'type', r ->> 'request_type'), r ->> 'status'); more_ar := more_en;
    when 'hr_employees' then
      area := 'hr'; en := 'Employee'; ar := 'موظف';
      name := coalesce(r ->> 'full_name', r ->> 'email', '');
      if tg_op = 'UPDATE' then
        -- Salary figures are never written into the log
        if (n ->> 'basic_salary', n ->> 'allowances') is distinct from (o ->> 'basic_salary', o ->> 'allowances') then
          more_en := 'salary changed'; more_ar := 'تغير الراتب';
        elsif n ->> 'status' is distinct from o ->> 'status' then
          more_en := 'status: ' || coalesce(n ->> 'status', '-'); more_ar := 'الحالة: ' || coalesce(n ->> 'status', '-');
        end if;
      end if;
    when 'hr_payroll_runs' then
      area := 'hr'; en := 'Salary record'; ar := 'سجل راتب';
      name := concat_ws(' — ', public.log_person(r ->> 'employee_id'), r ->> 'month');
      more_en := coalesce(r ->> 'status', ''); more_ar := more_en;
    when 'hr_attendance' then
      area := 'hr'; en := 'Attendance record'; ar := 'سجل حضور';
      -- Staff checking in and out is not an edit: only corrections by HR or the manager
      if tg_op = 'UPDATE' and not exists (select 1 from public.profiles p where p.id = actor and p.role::text in ('manager','hr')) then return new; end if;
      name := concat_ws(' — ', public.log_person(r ->> 'employee_id'), r ->> 'work_date');
    when 'profiles' then
      area := 'hr'; en := 'Access'; ar := 'الصلاحيات';
      if (n ->> 'role', n -> 'secondary_roles') is not distinct from (o ->> 'role', o -> 'secondary_roles') then return new; end if;
      name := coalesce(r ->> 'full_name', r ->> 'email', '');
      more_en := 'role: ' || coalesce(n ->> 'role', '-'); more_ar := 'الدور: ' || coalesce(n ->> 'role', '-');
    when 'monthly_performance_reports' then
      area := 'reports'; en := 'Monthly report'; ar := 'التقرير الشهري';
      name := (r ->> 'year') || '-' || lpad((((r ->> 'month')::int) + 1)::text, 2, '0');
      more_en := case when r ->> 'status' = 'approved' then 'final' else 'draft' end;
      more_ar := case when r ->> 'status' = 'approved' then 'نهائي' else 'مسودة' end;
    when 'documents' then
      area := 'other'; en := 'Document'; ar := 'مستند';
      name := coalesce(r ->> 'name', r ->> 'title', r ->> 'file_name', '');
    when 'announcements' then
      area := 'other'; en := 'Announcement'; ar := 'إعلان';
      name := coalesce(r ->> 'title', '');
    else
      return coalesce(new, old);
  end case;

  en := en || ' ' || case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'deleted' end || ': ' || coalesce(name, '');
  ar := case tg_op when 'INSERT' then 'إضافة ' when 'UPDATE' then 'تعديل ' else 'حذف ' end || ar || ': ' || coalesce(name, '');
  if coalesce(more_en, '') <> '' then en := en || ' (' || more_en || ')'; ar := ar || ' (' || more_ar || ')'; end if;

  select coalesce(nullif(to_jsonb(p) ->> 'full_name', ''), to_jsonb(p) ->> 'email')
    into actor_name from public.profiles p where p.id = actor;

  insert into public.activity_log (user_name, description_en, description_ar, area, actor_id, record_table, record_id)
  values (coalesce(actor_name, 'System'), en, ar, area, actor, tg_table_name, r ->> 'id');

  return coalesce(new, old);
exception when others then
  -- A problem in the log must never stop the person's work from being saved
  raise warning 'activity log: %', sqlerrm;
  return coalesce(new, old);
end $$;

-- Watch each table that exists
do $$
declare t text;
begin
  foreach t in array array['services','dsr_entries','invoices','receipts','quotations','clients','crm_leads',
    'hr_leave_requests','hr_requests','hr_employees','hr_payroll_runs','hr_attendance','profiles',
    'monthly_performance_reports','documents','announcements'] loop
    continue when to_regclass('public.' || t) is null;
    execute format('drop trigger if exists activity_log_change on public.%I', t);
    execute format('create trigger activity_log_change after insert or update or delete on public.%I
      for each row execute function public.log_change()', t);
  end loop;
end $$;

-- New entries appear on the page by themselves
do $$
begin
  alter publication supabase_realtime add table public.activity_log;
exception when others then null;   -- already added
end $$;

notify pgrst, 'reload schema';

commit;

-- The tables now being recorded
select c.relname as recorded_table
from pg_trigger t join pg_class c on c.oid = t.tgrelid
where t.tgname = 'activity_log_change'
order by 1;
