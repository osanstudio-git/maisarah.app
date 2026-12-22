-- =============================================================
-- Maisarah: tie Gonuc Insaat SPC's work and payments to quotation EL-2026-836 (one time)
-- Run once in the Supabase SQL Editor. Safe to run again. It deletes nothing.
-- It only fills links that are empty:
--   1. The company's work gets the quotation, but only when there is exactly ONE open work
--      with no quotation. With more than one, nothing is changed and the result says so.
--   2. The company's Sales Register lines that have no work and no quotation, entered on or
--      after the quotation date, get the quotation.
-- Payments then count in Mujtaba's "Collected" once Accounts verify them.
-- =============================================================
begin;

create temp table _gonuc on commit drop as
select q.id as quote, q.client_id, coalesce(public.safe_time(to_jsonb(q) ->> 'created_at'), now()) as quoted_at
  from public.quotations q
 where to_jsonb(q) ->> 'quote_number' = 'EL-2026-836'
 limit 1;

create temp table _works on commit drop as
select s.id from public.services s, _gonuc g
 where s.client_id = g.client_id and s.quotation_id is null and coalesce(s.status::text, '') <> 'cancelled';

update public.services s set quotation_id = g.quote
  from _gonuc g
 where s.id in (select id from _works) and (select count(*) from _works) = 1;

update public.dsr_entries d set quotation_id = g.quote
  from _gonuc g
 where d.client_id = g.client_id and d.service_id is null and d.quotation_id is null
   and coalesce(public.safe_time(to_jsonb(d) ->> 'created_at'), public.safe_time(to_jsonb(d) ->> 'date'), now()) >= g.quoted_at - interval '1 day';

-- Result
drop table if exists _result;
create temp table _result as
select (select count(*) from _gonuc) as quotation_found,
       (select count(*) from _works) as open_works_without_quotation,
       (select count(*) from public.services s, _gonuc g where s.quotation_id = g.quote) as works_linked,
       (select count(*) from public.dsr_entries d, _gonuc g
         where d.quotation_id = g.quote or d.service_id in (select s.id from public.services s where s.quotation_id = g.quote)) as register_lines_linked,
       (select coalesce(sum(public.dsr_line_received(d.status::text, d.paid_amount, d.amount)) filter (where coalesce(d.verified_by_accountant, false)), 0)
          from public.dsr_entries d, _gonuc g
         where d.quotation_id = g.quote or d.service_id in (select s.id from public.services s where s.quotation_id = g.quote)) as paid_verified;
commit;

select * from _result;
