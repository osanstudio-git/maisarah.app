-- =============================================================
-- Maisarah: real sales figures for each sales person
-- Run once in the Supabase SQL Editor, BEFORE the new app version is used.
-- Safe to run again. It does not delete anything; it only fills links that are empty.
--   1. A Sales Register line remembers the quotation it came from (quotation_id).
--   2. Old data is linked: register lines by the "Quote #..." note, quotations to the
--      lead of the same company and the same sales person.
--   3. From now on a new quotation finds its lead by itself, and an approved quotation
--      marks its lead Won.
--   4. sales_deals(): one person's deals with the money Accounts verified.
--      sales_team(): the same totals for every sales person (Manager and CRM only).
-- No targets, no commission, no VAT. The figures are for information only.
-- =============================================================
begin;

alter table public.dsr_entries add column if not exists quotation_id uuid references public.quotations(id) on delete set null;
alter table public.quotations add column if not exists approved_at timestamptz;
create index if not exists dsr_entries_quotation on public.dsr_entries (quotation_id);

-- Small helpers ---------------------------------------------------
-- The hidden details stored at the end of a lead's notes
create or replace function public.lead_meta(p_notes text)
returns jsonb language plpgsql immutable set search_path = public
as $$
declare m text;
begin
  m := substring(coalesce(p_notes, '') from '<!--CRM_META:(.*?)-->');
  if m is null then return '{}'::jsonb; end if;
  return m::jsonb;
exception when others then return '{}'::jsonb;
end $$;

-- A date or time typed as text; empty or wrong text gives nothing instead of an error
create or replace function public.safe_time(p_text text)
returns timestamptz language plpgsql immutable set search_path = public
as $$
begin
  return nullif(trim(coalesce(p_text, '')), '')::timestamptz;
exception when others then return null;
end $$;

-- A company name compared without case and extra spaces
create or replace function public.same_name(p_text text)
returns text language sql immutable set search_path = public
as $$ select nullif(regexp_replace(lower(trim(coalesce(p_text, ''))), '\s+', ' ', 'g'), '') $$;

-- Is this quotation a won deal?
create or replace function public.quote_is_won(q jsonb)
returns boolean language sql immutable set search_path = public
as $$ select lower(coalesce(q ->> 'status', '')) in ('approved', 'accepted') or q ->> 'client_decision' = 'accepted' $$;

-- The open lead a quotation belongs to: the same sales person, and the same client or company name
create or replace function public.lead_for_quote(p_creator text, p_client text, p_name text)
returns uuid language sql stable security definer set search_path = public
as $$
  select l.id from public.crm_leads l
   where p_creator is not null
     and to_jsonb(l) ->> 'assigned_to' = p_creator
     and lower(coalesce(to_jsonb(l) ->> 'status', '')) not in ('lost', 'rejected')
     and ((p_client is not null and to_jsonb(l) ->> 'converted_client_id' = p_client)
          or (public.same_name(p_name) is not null
              and public.same_name(p_name) in (public.same_name(to_jsonb(l) ->> 'company_name'), public.same_name(to_jsonb(l) ->> 'contact_name'))))
   order by (p_client is not null and to_jsonb(l) ->> 'converted_client_id' = p_client) desc,
            coalesce(public.safe_time(to_jsonb(l) ->> 'updated_at'), public.safe_time(to_jsonb(l) ->> 'created_at')) desc nulls last
   limit 1;
$$;

-- The quotation named in a register line's note ("Accepted from Quote #EL-2026-836")
create or replace function public.quote_in_note(p_note text, p_client text)
returns uuid language sql stable security definer set search_path = public
as $$
  select q.id from public.quotations q
   where substring(coalesce(p_note, '') from 'Quote #([^ ]+)') is not null
     and substring(coalesce(p_note, '') from 'Quote #([^ ]+)') in (coalesce(to_jsonb(q) ->> 'quote_number', ''), q.id::text)
   order by (p_client is not null and to_jsonb(q) ->> 'client_id' = p_client) desc
   limit 1;
$$;
revoke all on function public.lead_for_quote(text, text, text) from public, anon, authenticated;
revoke all on function public.quote_in_note(text, text) from public, anon, authenticated;

-- 1 and 3. Links made by the database ------------------------------
create or replace function public.link_quotation()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if public.quote_is_won(to_jsonb(new)) then new.approved_at := coalesce(new.approved_at, now());
  elsif tg_op = 'UPDATE' then new.approved_at := null; -- set back to pending: no longer a won deal
  end if;
  if new.lead_id is null and tg_op = 'INSERT' then
    new.lead_id := public.lead_for_quote(to_jsonb(new) ->> 'created_by', to_jsonb(new) ->> 'client_id', to_jsonb(new) ->> 'client_name');
  end if;
  return new;
end $$;
revoke all on function public.link_quotation() from public, anon, authenticated;
drop trigger if exists link_quotation on public.quotations;
create trigger link_quotation before insert or update on public.quotations
  for each row execute function public.link_quotation();

-- An approved quotation marks its lead Won (the app did this only when the link was already there)
create or replace function public.win_lead_of_quote()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.lead_id is null or not public.quote_is_won(to_jsonb(new)) then return null; end if;
  if tg_op = 'UPDATE' then
    if public.quote_is_won(to_jsonb(old)) and old.lead_id is not distinct from new.lead_id then return null; end if;
  end if;
  update public.crm_leads l
     set status = 'accepted',
         converted_at = coalesce(l.converted_at, now()),
         converted_client_id = coalesce(l.converted_client_id, (to_jsonb(new) ->> 'client_id')::uuid)
   where l.id = new.lead_id and lower(coalesce(l.status::text, '')) not in ('accepted', 'won');
  return null;
exception when others then
  raise warning 'lead not marked won: %', sqlerrm;
  return null;
end $$;
revoke all on function public.win_lead_of_quote() from public, anon, authenticated;
drop trigger if exists win_lead_of_quote on public.quotations;
create trigger win_lead_of_quote after insert or update of status, client_decision, lead_id on public.quotations
  for each row execute function public.win_lead_of_quote();

-- A register line made when a quotation is accepted remembers that quotation
create or replace function public.link_register_quote()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.quotation_id is null and coalesce(to_jsonb(new) ->> 'accountant_note', '') like '%Quote #%' then
    new.quotation_id := public.quote_in_note(to_jsonb(new) ->> 'accountant_note', to_jsonb(new) ->> 'client_id');
  end if;
  return new;
end $$;
revoke all on function public.link_register_quote() from public, anon, authenticated;
drop trigger if exists link_register_quote on public.dsr_entries;
create trigger link_register_quote before insert or update of accountant_note on public.dsr_entries
  for each row execute function public.link_register_quote();

-- 2. Old data ------------------------------------------------------
update public.quotations q
   set approved_at = coalesce(public.safe_time(to_jsonb(q) ->> 'client_decided_at'), public.safe_time(to_jsonb(q) ->> 'updated_at'), public.safe_time(to_jsonb(q) ->> 'created_at'))
 where q.approved_at is null and public.quote_is_won(to_jsonb(q));

update public.quotations q
   set lead_id = public.lead_for_quote(to_jsonb(q) ->> 'created_by', to_jsonb(q) ->> 'client_id', to_jsonb(q) ->> 'client_name')
 where q.lead_id is null
   and public.lead_for_quote(to_jsonb(q) ->> 'created_by', to_jsonb(q) ->> 'client_id', to_jsonb(q) ->> 'client_name') is not null;

update public.dsr_entries d
   set quotation_id = public.quote_in_note(to_jsonb(d) ->> 'accountant_note', to_jsonb(d) ->> 'client_id')
 where d.quotation_id is null and coalesce(to_jsonb(d) ->> 'accountant_note', '') like '%Quote #%'
   and public.quote_in_note(to_jsonb(d) ->> 'accountant_note', to_jsonb(d) ->> 'client_id') is not null;

-- 4. The figures ---------------------------------------------------
-- One person's deals. A deal is an approved quotation (made by the person or for their lead),
-- or a lead of theirs marked Won that has no approved quotation, so nothing is counted twice.
-- Money counts only on register lines of that deal: lines made from the quotation, or lines of its works.
-- collected = what Accounts verified; checking = entered as paid but not verified yet.
create or replace function public.sales_deals(p_person uuid default null, p_month date default null)
returns table (kind text, deal_id text, ref text, company text, won_at timestamptz, won_in_month boolean,
               amount numeric, collected numeric, checking numeric, collected_in_month numeric, works int)
language plpgsql stable security definer set search_path = public
as $$
declare
  who uuid := coalesce(p_person, auth.uid());
  m_from date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Muscat')::date))::date;
  m_to date := (date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Muscat')::date)) + interval '1 month')::date;
begin
  if auth.uid() is null or not public.is_office_person(auth.uid()) then raise exception 'Only staff can see sales'; end if;
  if who <> auth.uid() and not public.has_portal(array['manager', 'crm']) then raise exception 'You can see only your own sales'; end if;

  return query
  with my_leads as (
    select l.id, to_jsonb(l) as j, public.lead_meta(to_jsonb(l) ->> 'notes') as meta
      from public.crm_leads l where to_jsonb(l) ->> 'assigned_to' = who::text
  ),
  quotes as (
    select q.id, q.lead_id, to_jsonb(q) as j from public.quotations q
     where public.quote_is_won(to_jsonb(q))
       -- the lead's owner gets the deal; the maker of the quotation only when no one else owns the lead
       and (q.lead_id in (select id from my_leads)
            or (to_jsonb(q) ->> 'created_by' = who::text
                and not exists (select 1 from public.crm_leads o
                                 where o.id = q.lead_id and coalesce(to_jsonb(o) ->> 'assigned_to', who::text) <> who::text)))
  ),
  deals as (
    select 'quotation'::text as kind, q.id::text as deal_id, coalesce(q.j ->> 'quote_number', '') as ref,
           coalesce(nullif(q.j ->> 'client_name', ''), (select c.company_name from public.clients c where c.id::text = q.j ->> 'client_id'), '') as company,
           coalesce(public.safe_time(q.j ->> 'approved_at'), public.safe_time(q.j ->> 'client_decided_at'), public.safe_time(q.j ->> 'created_at')) as won_at,
           coalesce(nullif(q.j ->> 'total_amount', '')::numeric, nullif(q.j ->> 'subtotal', '')::numeric, 0) as amount,
           q.id as quote,
           array(select s.id from public.services s where s.quotation_id = q.id) as work_ids
      from quotes q
    union all
    select 'lead', l.id::text, coalesce(nullif(l.j ->> 'company_name', ''), l.j ->> 'contact_name', ''),
           coalesce((select c.company_name from public.clients c where c.id::text = l.j ->> 'converted_client_id'), ''),
           coalesce(public.safe_time(l.meta ->> 'closed_at'), public.safe_time(l.j ->> 'converted_at'), public.safe_time(l.j ->> 'updated_at'), public.safe_time(l.j ->> 'created_at')),
           coalesce(nullif(l.j ->> 'estimated_value', '')::numeric, 0),
           null::uuid,
           case when jsonb_typeof(l.meta -> 'work_ids') = 'array' and jsonb_array_length(l.meta -> 'work_ids') > 0
                then array(select s.id from public.services s where s.id::text in (select jsonb_array_elements_text(l.meta -> 'work_ids')))
                -- the work the sales person registered together with the client (saved within the same hour),
                -- never a work that belongs to a quotation, so no money is counted twice
                else array(select s.id from public.services s
                            where s.client_id::text = l.j ->> 'converted_client_id'
                              and s.quotation_id is null
                              and public.safe_time(l.j ->> 'converted_at') is not null
                              and public.safe_time(to_jsonb(s) ->> 'created_at') between public.safe_time(l.j ->> 'converted_at') - interval '1 hour'
                                                                                 and public.safe_time(l.j ->> 'converted_at') + interval '1 hour') end
      from my_leads l
     where lower(coalesce(l.j ->> 'status', '')) in ('accepted', 'won')
       and not exists (select 1 from quotes q where q.lead_id = l.id)
  ),
  lines as (
    select distinct d2.deal_id, e.id as line_id,
           public.dsr_line_received(e.status::text, e.paid_amount, e.amount) as received,
           coalesce((to_jsonb(e) ->> 'verified_by_accountant')::boolean, false) as verified,
           coalesce(public.safe_time(to_jsonb(e) ->> 'payment_date'), public.safe_time(to_jsonb(e) ->> 'date')) as paid_on
      from deals d2
      join public.dsr_entries e on (d2.quote is not null and e.quotation_id = d2.quote) or e.service_id = any(d2.work_ids)
  )
  select d.kind, d.deal_id, d.ref, d.company, d.won_at,
         d.won_at is not null and (d.won_at at time zone 'Asia/Muscat')::date >= m_from and (d.won_at at time zone 'Asia/Muscat')::date < m_to,
         -- a deal whose works were all cancelled is worth nothing now
         case when cardinality(d.work_ids) > 0
                   and not exists (select 1 from public.services s where s.id = any(d.work_ids) and coalesce(s.status::text, '') <> 'cancelled')
              then 0 else d.amount end,
         coalesce((select sum(x.received) from lines x where x.deal_id = d.deal_id and x.verified), 0),
         coalesce((select sum(x.received) from lines x where x.deal_id = d.deal_id and not x.verified), 0),
         coalesce((select sum(x.received) from lines x where x.deal_id = d.deal_id and x.verified
                     and (x.paid_on at time zone 'Asia/Muscat')::date >= m_from and (x.paid_on at time zone 'Asia/Muscat')::date < m_to), 0),
         cardinality(d.work_ids)
    from deals d
   order by d.won_at desc nulls last;
end $$;
revoke all on function public.sales_deals(uuid, date) from public, anon;
grant execute on function public.sales_deals(uuid, date) to authenticated;

-- Every sales person's totals for one month (Manager and CRM)
create or replace function public.sales_team(p_month date default null)
returns table (person uuid, person_name text, won_count int, won_value numeric, collected_in_month numeric, waiting numeric)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_portal(array['manager', 'crm']) then raise exception 'Only the manager and CRM can see the team'; end if;
  return query
  with people as (
    select distinct x as person from (
      select (to_jsonb(q) ->> 'created_by')::uuid as x from public.quotations q where public.quote_is_won(to_jsonb(q))
      union all
      select (to_jsonb(l) ->> 'assigned_to')::uuid from public.crm_leads l where lower(coalesce(l.status::text, '')) in ('accepted', 'won')
    ) p where x is not null and exists (select 1 from public.profiles pr where pr.id = x)
  )
  select p.person, public.person_name(p.person),
         count(*) filter (where d.won_in_month)::int,
         coalesce(sum(d.amount) filter (where d.won_in_month), 0),
         coalesce(sum(d.collected_in_month), 0),
         coalesce(sum(greatest(d.amount - d.collected, 0)), 0)
    from people p cross join lateral public.sales_deals(p.person, p_month) d
   group by p.person
   order by 4 desc, 2;
end $$;
revoke all on function public.sales_team(date) from public, anon;
grant execute on function public.sales_team(date) to authenticated;

commit;

-- Result: approved quotations, how many of them now have a lead, and register lines tied to a quotation
select (select count(*) from public.quotations q where public.quote_is_won(to_jsonb(q))) as approved_quotations,
       (select count(*) from public.quotations q where public.quote_is_won(to_jsonb(q)) and q.lead_id is not null) as approved_with_lead,
       (select count(*) from public.quotations q where q.lead_id is not null) as quotations_with_lead,
       (select count(*) from public.dsr_entries d where d.quotation_id is not null) as register_lines_with_quotation;
