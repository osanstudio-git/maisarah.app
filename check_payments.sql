-- Finds payments the old "Log payment" may have got wrong.
-- Run in Supabase → SQL Editor. It only reads: nothing is changed.
-- Run the queries one at a time.

-- 1. Possibly counted twice: the same receipt on more than one Sales Register line
select receipt_number,
       company_name,
       count(*)                                  as lines,
       sum(coalesce(paid_amount, amount))        as counted_omr,
       string_agg(payment_date::text, ', ')      as dates
from public.dsr_entries
where coalesce(receipt_number, '') <> ''
group by receipt_number, company_name
having count(*) > 1
order by receipt_number;

-- 2. Possibly lost: a receipt that is on no Sales Register line
-- (read as JSON, so a column your table does not have shows as empty instead of failing)
select x.j ->> 'receipt_number' as receipt_number,
       c.company_name,
       x.j ->> 'amount_paid'    as amount_paid,
       x.j ->> 'status'         as status,
       x.j ->> 'created_at'     as created_at
from (select to_jsonb(r) as j from public.receipts r) x
left join public.clients c on c.id::text = x.j ->> 'client_id'
where not exists (
  select 1 from public.dsr_entries d
  where d.receipt_number = x.j ->> 'receipt_number'
     or to_jsonb(d) ->> 'receipt_id' = x.j ->> 'id'
)
order by x.j ->> 'created_at' desc;

-- 3. Which columns the receipts table really has
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'receipts'
order by ordinal_position;
