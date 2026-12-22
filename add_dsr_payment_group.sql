-- One payment for several services: each service stays its own register line
-- (its own department, amount and work), and the lines of one payment share a group.
-- The register shows a group as one line with the total, one verification and one Tally invoice.
-- Adds one empty column; nothing else changes. Safe to run again.
begin;

alter table public.dsr_entries add column if not exists payment_group uuid;
create index if not exists dsr_entries_payment_group_idx on public.dsr_entries (payment_group)
  where payment_group is not null;

comment on column public.dsr_entries.payment_group is
  'Lines paid together in one payment (several services, one total, one invoice). Empty for a single line.';

commit;

select count(*) as lines_in_register,
       count(*) filter (where payment_group is not null) as lines_in_a_group
  from public.dsr_entries;
