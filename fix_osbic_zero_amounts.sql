-- OSBIC lines saved with amount 0 although their own note says the total
-- (7 KSA Audit lines: OMR 50 each, 1 Feasibility Study line: OMR 25) = OMR 375 not shown as owed.
-- Sets the amount to the note's total. They stay Unpaid. Only lines still Unpaid with amount 0 change.
-- Safe to run again.

begin;

update dsr_entries d
set amount              = t.total,
    profit              = t.total - coalesce(d.gov_fee, 0),
    total_agreed_amount = t.total,
    remaining_balance   = t.total
from (
  select id, (regexp_match(accountant_note, 'Total:\s*OMR\s*([0-9.]+)'))[1]::numeric as total
  from dsr_entries
  where id in ('29a3618a-ef34-4e0e-b5e0-94c8dd01e4ba', 'ea84c563-0448-4673-8997-3f6bb01dc985',
               'ec05294f-d32a-4c3b-8780-09f38c53dec8', 'eeb0c867-566c-4762-b798-936705fb4bcb',
               'ae600988-b988-414e-8b46-1659538b0bff', '378eca93-08d7-4ad3-ad9a-9d77c46c07e0',
               '4fbd72b3-2183-49e2-bf55-e7fb70c10ea7', '4651b2af-a3e4-4f19-a063-96691d5bd424')
) t
where d.id = t.id
  and d.status::text = 'Unpaid'
  and coalesce(d.amount, 0) = 0
  and t.total > 0;

commit;

-- Result: the 8 lines with their amounts now
select d.company_name, d.service_name, d.date, d.cr_number, d.status::text as status,
       d.amount, d.profit, d.total_agreed_amount, d.remaining_balance
from dsr_entries d
where d.id in ('29a3618a-ef34-4e0e-b5e0-94c8dd01e4ba', 'ea84c563-0448-4673-8997-3f6bb01dc985',
               'ec05294f-d32a-4c3b-8780-09f38c53dec8', 'eeb0c867-566c-4762-b798-936705fb4bcb',
               'ae600988-b988-414e-8b46-1659538b0bff', '378eca93-08d7-4ad3-ad9a-9d77c46c07e0',
               '4fbd72b3-2183-49e2-bf55-e7fb70c10ea7', '4651b2af-a3e4-4f19-a063-96691d5bd424')
order by d.company_name, d.date;
