-- Keeps the invoice status of a work in step with its Sales Register (dsr_entries).
-- It builds on link_work_payments.sql (run that one first).
--
-- Whenever a Sales Register line of a work is added, changed or deleted:
--   1. the work's payment status is recalculated (unpaid / partially_paid / paid), and
--   2. the latest invoice of that work follows it.
--
-- What it does to the invoice:
--   paid           -> 'paid'
--   partially_paid -> 'partially_paid'
--   nothing paid   -> 'unpaid', but 'draft', 'sent' and 'overdue' invoices are left as they are
--   cancelled invoices are never changed.
-- A status your database does not allow is skipped, never forced.
-- Run in the Supabase SQL Editor. Safe to run again.

-- Is this status allowed for invoices.status? (works for text columns and for enum columns)
create or replace function public.invoice_status_allowed(p text)
returns boolean language sql stable as $$
  select case
    when t.typtype = 'e' then exists (select 1 from pg_enum e where e.enumtypid = t.oid and e.enumlabel = p)
    else true
  end
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  where a.attrelid = 'public.invoices'::regclass and a.attname = 'status' and not a.attisdropped;
$$;

create or replace function public.refresh_invoice_status(p_service uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pay text;
  v_inv uuid;
  v_now text;
  v_new text;
begin
  if p_service is null then return; end if;

  -- the work's own payment status first
  perform public.refresh_work_payment(p_service);
  select payment_status::text into v_pay from public.services where id = p_service;

  -- the latest invoice that is not cancelled
  select id, status::text into v_inv, v_now
  from public.invoices
  where service_id = p_service and status::text <> 'cancelled'
  order by created_at desc
  limit 1;
  if v_inv is null then return; end if;

  v_new := case
    when v_pay = 'paid' then 'paid'
    when v_pay = 'partially_paid' then 'partially_paid'
    when v_now in ('draft', 'sent', 'overdue') then v_now
    else 'unpaid'
  end;

  if v_new is distinct from v_now and public.invoice_status_allowed(v_new) then
    execute format('update public.invoices set status = %L where id = %L', v_new, v_inv);
  end if;
end $$;

revoke all on function public.refresh_invoice_status(uuid) from public, anon, authenticated;

create or replace function public.dsr_refresh_invoice_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then
    perform public.refresh_invoice_status(old.service_id);
  end if;
  if tg_op <> 'DELETE' then
    perform public.refresh_invoice_status(new.service_id);
  end if;
  return null;
end $$;

drop trigger if exists dsr_invoice_status on public.dsr_entries;
create trigger dsr_invoice_status
after insert or update or delete on public.dsr_entries
for each row execute function public.dsr_refresh_invoice_status();

-- Bring the invoices of works that already have register lines up to date
select public.refresh_invoice_status(service_id)
from (select distinct service_id from public.dsr_entries where service_id is not null) linked;

notify pgrst, 'reload schema';
