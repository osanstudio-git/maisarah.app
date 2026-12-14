-- Links the payment status of a work (Assign Work) to the Sales Register (dsr_entries).
-- After this, the status is calculated from the register lines of the work:
--   nothing received  -> unpaid
--   money still owing -> partially_paid
--   otherwise         -> paid
-- Works with no register line keep the status they have now.
-- Run in the Supabase SQL Editor. Safe to run again.

alter table public.services add column if not exists payment_status text default 'unpaid';
alter table public.services add column if not exists charge_amount numeric;
alter table public.services add column if not exists budget numeric;
alter table public.services add column if not exists duration_type text;
alter table public.dsr_entries add column if not exists service_id uuid references public.services(id) on delete set null;
alter table public.dsr_entries add column if not exists paid_amount numeric;
alter table public.dsr_entries add column if not exists remaining_balance numeric;

create index if not exists dsr_entries_service_id_idx on public.dsr_entries (service_id);

create or replace function public.refresh_work_payment(p_service uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_received numeric;
  v_owing numeric;
  v_fee numeric;
  v_cycle text;
  v_status text;
begin
  if p_service is null then return; end if;

  select
    coalesce(sum(case when status::text in ('Paid', 'Partial')
      then case when coalesce(paid_amount, 0) > 0 then paid_amount else coalesce(amount, 0) end
      else 0 end), 0),
    coalesce(sum(case
      when status::text = 'Unpaid' then coalesce(amount, 0)
      when status::text = 'Partial' then coalesce(remaining_balance, 0)
      else 0 end), 0)
  into v_received, v_owing
  from public.dsr_entries
  where service_id = p_service;

  select coalesce(nullif(charge_amount, 0), budget, 0), coalesce(duration_type::text, '')
  into v_fee, v_cycle
  from public.services where id = p_service;

  v_status := case
    when v_received <= 0 then 'unpaid'
    when v_owing > 0.0005 then 'partially_paid'
    -- a one-time work also has to reach its fee; repeating works are judged by what is owing
    when v_cycle not in ('monthly', 'quarterly', 'half_yearly', 'annual', 'yearly', 'recurring')
      and v_fee - v_received > 0.0005 then 'partially_paid'
    else 'paid'
  end;

  update public.services set payment_status = v_status
  where id = p_service and payment_status::text is distinct from v_status;
end $$;

revoke all on function public.refresh_work_payment(uuid) from public, anon, authenticated;

create or replace function public.dsr_refresh_work_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then
    perform public.refresh_work_payment(old.service_id);
  end if;
  if tg_op <> 'DELETE' then
    perform public.refresh_work_payment(new.service_id);
  end if;
  return null;
end $$;

drop trigger if exists dsr_work_payment on public.dsr_entries;
create trigger dsr_work_payment
after insert or update or delete on public.dsr_entries
for each row execute function public.dsr_refresh_work_payment();

-- A changed fee or billing cycle can change the status too
create or replace function public.services_refresh_work_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.dsr_entries where service_id = new.id) then
    perform public.refresh_work_payment(new.id);
  end if;
  return null;
end $$;

drop trigger if exists services_work_payment on public.services;
create trigger services_work_payment
after update of charge_amount, budget, duration_type on public.services
for each row execute function public.services_refresh_work_payment();

-- Bring works that already have register lines up to date
select public.refresh_work_payment(service_id)
from (select distinct service_id from public.dsr_entries where service_id is not null) linked;

notify pgrst, 'reload schema';
