-- One time: the lines Rahma gave show "mohmeed albloshi · Rahma (Ruwi office)" in Given by.
-- Only Rahma gave them, so the contact becomes just "Rahma (Ruwi office)". Safe to run again.
begin;

update public.dsr_entries
   set partner_contact = 'Rahma (Ruwi office)'
 where partner_contact ilike '%Rahma (Ruwi office)%'
   and partner_contact <> 'Rahma (Ruwi office)';

commit;

select company_name, cr_number, date, partner_contact
  from public.dsr_entries
 where partner_contact ilike '%rahma%'
 order by date;
