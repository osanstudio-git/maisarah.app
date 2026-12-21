-- =============================================================
-- Maisarah: Phase 1, step 5 (Tally invoice and confirmed payments)
-- Run once in the Supabase SQL Editor, BEFORE the new app version is used.
-- Safe to run again. It does not delete anything.
--   1. Accounts add the Tally invoice number and its PDF to a Sales Register line.
--      Invoices are still made in Tally; the portal only keeps the number and the PDF.
--   2. The client sees the invoice number and opens the PDF on the Payments page.
--   3. The client's balance counts only payments the accountant has verified.
--      A payment not verified yet is shown as "being checked", not as paid.
--   4. The client is told when a payment is verified.
-- Work referred by a B2B partner is billed to the partner: the client does not see that invoice.
-- If client_portal_requests.sql or work_dates_files.sql is run again, run this file again after it.
-- =============================================================
begin;

alter table public.dsr_entries add column if not exists invoice_file_path text;
alter table public.dsr_entries add column if not exists invoice_file_name text;

-- 1. Accounts may keep invoice PDFs in each company's "invoices" folder ------
-- Same rules as before, with one more: accounts can read and add files under companies/<client>/invoices/
create or replace function public.can_read_document(path text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare
  first text := split_part(path, '/', 1);
  company text;
begin
  if auth.uid() is null then return false; end if;
  if first = 'hr_documents' then return public.is_hr_person(auth.uid()); end if;
  company := public.document_company(path);

  if public.is_office_person(auth.uid()) then
    return public.sees_all_clients(auth.uid())
        or coalesce(public.can_see_company(company), false)
        or (first = 'jobs' and exists (select 1 from public.services s
              where s.id::text = split_part(path, '/', 2) and to_jsonb(s) ->> 'employee_id' = auth.uid()::text))
        or (first = 'companies' and split_part(path, '/', 3) = 'invoices' and public.has_portal(array['accountant']));
  end if;

  -- A client: own uploads, older own folder, and what was shared with them
  if not public.is_my_client_folder(path) then return false; end if;
  if first = 'companies' and split_part(path, '/', 3) = 'uploads' then return true; end if;
  if first not in ('companies', 'jobs') then return true; end if;
  return exists (select 1 from public.document_files f where f.path = can_read_document.path and f.shared);
end $$;

-- Money received on one Sales Register line, the same way the register counts it
create or replace function public.dsr_line_received(p_status text, p_paid numeric, p_amount numeric)
returns numeric language sql immutable set search_path = public
as $$
  select case when p_status in ('Paid', 'Partial')
              then case when coalesce(p_paid, 0) > 0 then p_paid else coalesce(p_amount, 0) end
              else 0 end;
$$;

-- Accounts save the Tally invoice of a line: the number, and the PDF when there is one.
-- The PDF is uploaded first to companies/<client>/invoices/.
create or replace function public.attach_tally_invoice(p_line text, p_number text, p_path text default null, p_name text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare
  d record;
  v_number text := nullif(left(trim(coalesce(p_number, '')), 60), '');
  v_name text;
  v_partner boolean;
begin
  if not public.has_portal(array['accountant', 'manager']) then raise exception 'Only accounts can add an invoice'; end if;
  if v_number is null then raise exception 'number_needed'; end if;
  select x.id, x.client_id::text as client, x.service_name, x.invoice_file_path,
         coalesce(to_jsonb(x) ->> 'b2b_partner_name', '') <> '' as partner
    into d from public.dsr_entries x where x.id::text = p_line for update;
  if not found then raise exception 'not_found'; end if;
  v_partner := d.partner;

  if p_path is not null then
    if d.client is null then raise exception 'no_client'; end if;
    if p_path not like 'companies/' || d.client || '/invoices/%' or p_path like '%..%' then raise exception 'wrong_place'; end if;
    v_name := coalesce(nullif(left(trim(coalesce(p_name, '')), 200), ''), 'Invoice ' || v_number || '.pdf');
  end if;

  update public.dsr_entries
     set invoice_issued = true, invoice_number = v_number,
         invoice_file_path = coalesce(p_path, invoice_file_path),
         invoice_file_name = coalesce(v_name, invoice_file_name)
   where id = d.id;

  if p_path is not null then
    -- Shared with the client (the client is told by the "new document" notice), unless a partner pays
    insert into public.document_files (path, client_id, file_name, shared, uploaded_by)
    values (p_path, d.client, 'Tax invoice ' || v_number || ' · ' || coalesce(d.service_name, ''), not v_partner, auth.uid())
    on conflict (path) do update set file_name = excluded.file_name, shared = excluded.shared;
    -- An older PDF of this line is no longer shown to the client
    if d.invoice_file_path is not null and d.invoice_file_path <> p_path then
      update public.document_files set shared = false where path = d.invoice_file_path;
    end if;
  end if;
end $$;
revoke all on function public.attach_tally_invoice(text, text, text, text) from public, anon;
grant execute on function public.attach_tally_invoice(text, text, text, text) to authenticated;

-- Accounts remove the invoice from a line (made by mistake). The PDF stays in storage but the client no longer sees it.
create or replace function public.clear_tally_invoice(p_line text)
returns void language plpgsql security definer set search_path = public
as $$
declare old_path text;
begin
  if not public.has_portal(array['accountant', 'manager']) then raise exception 'Only accounts can remove an invoice'; end if;
  select invoice_file_path into old_path from public.dsr_entries where id::text = p_line for update;
  if not found then raise exception 'not_found'; end if;
  update public.dsr_entries set invoice_issued = false, invoice_number = null, invoice_file_path = null, invoice_file_name = null
   where id::text = p_line;
  if old_path is not null then update public.document_files set shared = false where path = old_path; end if;
end $$;
revoke all on function public.clear_tally_invoice(text) from public, anon;
grant execute on function public.clear_tally_invoice(text) to authenticated;

-- 4. The client is told when the accountant verifies a payment ------------
create or replace function public.notify_client_payment()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  got numeric := public.dsr_line_received(new.status::text, new.paid_amount, new.amount);
  person uuid;
begin
  if not coalesce(new.verified_by_accountant, false) or coalesce(old.verified_by_accountant, false)
     or got <= 0 or new.client_id is null or coalesce(to_jsonb(new) ->> 'b2b_partner_name', '') <> '' then
    return null;
  end if;
  for person in select public.client_logins(new.client_id::text) loop
    insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table)
    values (auth.uid(), person, person, 'Payment confirmed · تم تأكيد الدفعة',
            concat_ws(' · ', nullif(new.service_name, ''), 'OMR ' || to_char(got, 'FM999999990.000')), 'general', 'dsr_entries');
  end loop;
  return null;
exception when others then
  raise warning 'payment notice: %', sqlerrm;
  return null;
end $$;
revoke all on function public.notify_client_payment() from public, anon, authenticated;
drop trigger if exists notify_client_payment on public.dsr_entries;
create trigger notify_client_payment after update of verified_by_accountant on public.dsr_entries
  for each row execute function public.notify_client_payment();

-- 2 and 3. my_works(): verified payments only, invoices, and the list of confirmed payments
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
  ), linked as (
    select m.id as work, d.* from mine m join public.dsr_entries d on d.service_id = m.id
    union all
    -- A sale entered without choosing the work, when only one work of this client has that name
    select m.id, d.* from mine m join public.dsr_entries d
        on d.service_id is null and d.client_id = m.client_id and lower(trim(d.service_name)) = m.name
     where m.same_name = 1
       and not exists (select 1 from public.dsr_entries x where x.service_id = m.id)
  ), lines as (
    select l.work, l.id as line, l.status::text as status, coalesce(l.amount, 0) as amount,
           coalesce(l.remaining_balance, 0) as remaining, coalesce((to_jsonb(l) ->> 'total_agreed_amount')::numeric, 0) as agreed,
           public.dsr_line_received(l.status::text, l.paid_amount, l.amount) as got, coalesce(l.verified_by_accountant, false) as ok,
           coalesce(l.payment_date, l.date) as paid_on,
           coalesce(to_jsonb(l) ->> 'b2b_partner_name', '') <> '' as partner,
           l.invoice_issued, nullif(trim(coalesce(l.invoice_number, '')), '') as invoice_number,
           l.invoice_file_path, l.created_at
      from linked l
  ), amounts as (
    select work, line, ok, got, paid_on, partner, invoice_issued, invoice_number, invoice_file_path, created_at,
           case when ok then got else 0 end as received,
           case when ok then 0 else got end as checking,
           -- what the line still asks for; money not verified yet is still owed
           case when status = 'Unpaid' then coalesce(nullif(amount, 0), nullif(remaining, 0), agreed)
                when status = 'Partial' then case when remaining > 0 then remaining else greatest(agreed - got, 0) end
                else 0 end
           + case when ok then 0 else got end as owing
      from lines
  ), sums as (
    select work, sum(received) as received, sum(checking) as checking, sum(owing) as owing,
           coalesce(jsonb_agg(jsonb_build_object('date', paid_on, 'amount', got) order by paid_on) filter (where ok and got > 0), '[]'::jsonb) as payments,
           coalesce(jsonb_agg(jsonb_build_object('number', invoice_number, 'path', invoice_file_path) order by created_at)
                    filter (where invoice_issued and invoice_number is not null and not partner), '[]'::jsonb) as invoices
      from amounts group by work
  ), money as (
    select m.*, s.received, s.checking, s.payments, s.invoices,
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
                           when received <= 0 and checking > 0 then 'checking'
                           when received <= 0 then 'unpaid'
                           when owing > 0.0005 then 'partially_paid'
                           else 'paid' end,
    'received',       received,
    'checking',       nullif(checking, 0),
    'owing',          case when received <= 0 then nullif(owing, 0) else owing end,
    'payments',       coalesce(payments, '[]'::jsonb),
    'invoices',       coalesce(invoices, '[]'::jsonb),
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

notify pgrst, 'reload schema';
commit;

-- Result: what clients will see differently after this change
select
  (select count(*) from public.dsr_entries d
    where d.status::text in ('Paid', 'Partial') and not coalesce(d.verified_by_accountant, false)
      and d.client_id is not null)                                  as paid_lines_not_verified,
  (select count(distinct d.client_id) from public.dsr_entries d
    where d.status::text in ('Paid', 'Partial') and not coalesce(d.verified_by_accountant, false)
      and d.client_id is not null)                                  as clients_with_payments_being_checked,
  (select count(*) from public.dsr_entries d
    where coalesce(d.invoice_issued, false) and nullif(trim(coalesce(d.invoice_number, '')), '') is null) as tally_invoices_without_number;
