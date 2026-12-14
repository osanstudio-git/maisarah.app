-- Remembers who assigned each work, so CRM can filter "My clients and works"
-- Run once in Supabase → SQL Editor. Safe to run again.

alter table public.services add column if not exists assigned_by uuid;

-- Filled in by the database for every new work, from any screen.
-- Set after adding the column, so older works stay empty.
alter table public.services alter column assigned_by set default auth.uid();

-- Lets the app see the new column straight away
notify pgrst, 'reload schema';
