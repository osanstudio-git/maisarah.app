-- READ ONLY. Changes nothing. Every line (paid and unpaid) of the 4 groups the check found,
-- with the fields that tell one job from another (CR, partner, contact, totals).

select d.company_name, d.service_name, d.date, d.status::text as status,
       d.amount, d.gov_fee, d.paid_amount, d.total_agreed_amount, d.remaining_balance,
       d.cr_number, d.b2b_partner_name, d.partner_contact,
       d.payment_date, d.employee_name, d.verified_by_accountant as verified,
       (d.service_id is not null) as linked_to_work,
       d.created_at::date as typed_on, d.accountant_note, d.id as line_id
from dsr_entries d
where (d.company_name ilike '%asas service safa%' and d.service_name ilike 'feasibility%')
   or (d.company_name ilike 'osbic%' and (d.service_name ilike 'feasibility%' or d.service_name ilike 'ksa audit%'))
order by lower(d.company_name), lower(d.service_name), d.date, d.created_at;
