-- Date the client approached / agreed (set when CRM converts a lead and assigns work).
alter table public.services add column if not exists request_date date;

-- Old works: use the created date so the column is never empty.
update public.services set request_date = created_at::date where request_date is null;
