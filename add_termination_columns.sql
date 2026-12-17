-- Adds a note, the notice date and the person's old role to each termination case.
-- The old role is kept so a case can be reopened and the login restored.
-- Safe to run more than once.
alter table public.hr_terminations add column if not exists notes text;
alter table public.hr_terminations add column if not exists notice_date date;
alter table public.hr_terminations add column if not exists previous_role text;
