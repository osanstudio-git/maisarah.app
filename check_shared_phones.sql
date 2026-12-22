-- =============================================================
-- Maisarah: the companies that share a phone number (for 6c)
-- Only reads. It changes nothing.
-- Each group is one phone number (matched on its last 8 digits).
-- Archived companies are left out.
-- =============================================================
with c as (
  select x.id::text as id,
         to_jsonb(x) as j,
         nullif(right(regexp_replace(coalesce(to_jsonb(x) ->> 'phone', ''), '\D', '', 'g'), 8), '') as phone
    from public.clients x
   where coalesce((to_jsonb(x) ->> 'is_archived')::boolean, false) = false
),
shared as (
  select phone from c where phone is not null and length(phone) = 8
   group by phone having count(*) > 1
)
select dense_rank() over (order by c.phone) as phone_group,
       '****' || right(c.phone, 4) as phone_ends_with,
       c.j ->> 'company_name' as company,
       coalesce(c.j ->> 'cr_number', '') as cr_number,
       coalesce(nullif(c.j ->> 'contact_person', ''), nullif(c.j ->> 'contact_name', ''), nullif(c.j ->> 'owner_name', ''), '') as contact,
       coalesce(c.j ->> 'email', '') as email,
       coalesce(nullif(c.j ->> 'referred_by_name', ''), nullif(c.j ->> 'b2b_partner_name', ''), '') as referred_by,
       coalesce(c.j ->> 'client_type', '') as client_type
  from c join shared s on s.phone = c.phone
 order by phone_group, company;
