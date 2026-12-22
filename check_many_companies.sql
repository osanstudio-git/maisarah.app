-- =============================================================
-- Maisarah: check for 6c (one person with many companies)
-- Only reads. It changes nothing.
-- Counts companies that seem to belong to the same person:
-- the same email, the same phone (last 8 digits), or the same portal login.
-- Archived companies are left out.
-- =============================================================
with c as (
  select x.id::text as id,
         nullif(lower(trim(to_jsonb(x) ->> 'email')), '') as email,
         nullif(right(regexp_replace(coalesce(to_jsonb(x) ->> 'phone', ''), '\D', '', 'g'), 8), '') as phone,
         nullif(to_jsonb(x) ->> 'portal_user_id', '') as login
    from public.clients x
   where coalesce((to_jsonb(x) ->> 'is_archived')::boolean, false) = false
),
by_email as (select email, count(*) n from c where email is not null group by email having count(*) > 1),
by_phone as (select phone, count(*) n from c where phone is not null and length(phone) = 8 group by phone having count(*) > 1),
by_login as (select login, count(*) n from c where login is not null group by login having count(*) > 1)
select (select count(*) from c) as companies,
       (select count(*) from by_email) as emails_with_many_companies,
       (select coalesce(sum(n), 0) from by_email) as companies_sharing_an_email,
       (select count(*) from by_phone) as phones_with_many_companies,
       (select coalesce(sum(n), 0) from by_phone) as companies_sharing_a_phone,
       (select count(*) from by_login) as logins_with_many_companies,
       (select coalesce(max(n), 0) from by_email) as most_companies_one_email;
