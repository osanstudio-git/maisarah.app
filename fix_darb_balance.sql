-- Darb Al Talaq Trading Llc - Income tax 2024 n 2025 filing
-- Client paid 50 (13 Dec) + 44.95 (15 Dec) = 94.95. Gov fee 14.95, profit 80. Nothing is owed.
-- Fixes only the first line: agreed 90 -> 94.95, balance 40 -> 0.
-- Dates, amounts, gov fee and profit of both lines stay as they are. Safe to run again.

begin;

update dsr_entries
set total_agreed_amount = 94.95,
    remaining_balance   = 0
where id = 'a434c1de-4f01-40b2-839f-6c5b8d156778';

commit;

-- Result: both lines, and whether the client exists
select d.date, d.service_name, d.amount, d.gov_fee, d.profit, d.status::text as status,
       d.total_agreed_amount, d.remaining_balance, d.client_id::text as client_id,
       (select c.company_name from clients c where c.id = d.client_id) as client_in_clients
from dsr_entries d
where d.id in ('a434c1de-4f01-40b2-839f-6c5b8d156778', '9a2ff6e8-a2da-4a24-8d97-27abaaa3c41a')
order by d.date;
