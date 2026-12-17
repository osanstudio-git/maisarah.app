-- Waiting for client: lets an employee say a work cannot move because the client has not sent
-- documents or information (or that the work has not started because of a heavy workload).
-- While a work waits for the client, those days do not count toward "late" or the 30 day rule.
-- Safe to run more than once.

alter table public.services add column if not exists wait_reason text;
alter table public.services add column if not exists wait_note   text;
alter table public.services add column if not exists wait_since  timestamptz;
alter table public.services add column if not exists wait_days   integer not null default 0;

select 'OK: waiting-for-client columns are ready' as result;
