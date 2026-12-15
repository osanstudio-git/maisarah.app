-- Adds two work statuses that the app uses but the database does not have yet.
-- Without them "Cancel work" fails, and open works are not cancelled when a client is archived.
-- Run in Supabase > SQL Editor. Safe to run again.

alter type public.service_status add value if not exists 'cancelled';
alter type public.service_status add value if not exists 'started';

notify pgrst, 'reload schema';
