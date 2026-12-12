-- Save the contract value and the amount still owed on every sale.
-- Run once in the Supabase SQL Editor. Safe to run again.

alter table public.dsr_entries
  add column if not exists paid_amount numeric default 0,
  add column if not exists total_agreed_amount numeric,
  add column if not exists remaining_balance numeric;

-- 1) Recover older part-paid sales from the text saved with them ("Bal: OMR 200")
update public.dsr_entries
set remaining_balance = substring(payment_reference from 'Bal: OMR ([0-9]+(?:\.[0-9]+)?)')::numeric
where status = 'Partial'
  and coalesce(remaining_balance, 0) = 0
  and payment_reference ~ 'Bal: OMR [0-9]';

update public.dsr_entries
set total_agreed_amount = coalesce(nullif(paid_amount, 0), amount, 0) + remaining_balance
where status = 'Partial'
  and total_agreed_amount is null
  and remaining_balance > 0;

-- 2) Recover from the note ("... / Total: OMR 300")
update public.dsr_entries
set total_agreed_amount = substring(accountant_note from 'Total: OMR ([0-9]+(?:\.[0-9]+)?)')::numeric
where status = 'Partial'
  and total_agreed_amount is null
  and accountant_note ~ 'Total: OMR [0-9]'
  and substring(accountant_note from 'Total: OMR ([0-9]+(?:\.[0-9]+)?)')::numeric
      > coalesce(nullif(paid_amount, 0), amount, 0);

update public.dsr_entries
set remaining_balance = total_agreed_amount - coalesce(nullif(paid_amount, 0), amount, 0)
where status = 'Partial'
  and coalesce(remaining_balance, 0) = 0
  and total_agreed_amount > coalesce(nullif(paid_amount, 0), amount, 0);

-- Make the new columns visible to the app straight away
notify pgrst, 'reload schema';

-- 3) Part-paid sales whose balance is still unknown. Open each one and enter the Contract Value.
select date, employee_name, company_name, service_name, coalesce(nullif(paid_amount, 0), amount) as paid
from public.dsr_entries
where status = 'Partial' and coalesce(remaining_balance, 0) = 0
order by date desc;
