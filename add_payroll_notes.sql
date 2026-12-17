-- Adds a note (reason for overtime, bonus or deductions) to each monthly payroll record.
-- Safe to run more than once.
alter table public.hr_payroll_runs add column if not exists notes text;
