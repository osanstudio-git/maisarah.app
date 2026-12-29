-- Gonuc Insaat SPC: undo the accidental Reopen + Accept of quotation EL-2026-836 on 23 Dec,
-- and join the two Gonuc leads into the handed-over one.
-- Safe to run more than once. Nothing is changed if any step fails (all or nothing).

begin;

-- 1. Quotation: approved date back to 19 Dec 15:41 (Muscat), and linked to the handed-over lead
update quotations
set approved_at = '2026-12-19 11:41:16+00',
    lead_id     = 'e1891af8-30af-4d8b-9ec5-1cd1e01d699f'
where id = 'eb9ff88d-cfb1-49c8-97a0-997dd9fa1369'
  and quote_number = 'EL-2026-836';

-- 2. Cancel the duplicate job made on 23 Dec (works are cancelled, never deleted)
update client_jobs
set status = 'cancelled',
    description = description || ' [Cancelled 23 Dec: duplicate made by accepting the quotation again]'
where id = '72a40bc0-d66c-4a27-afba-ec005eb069a8'
  and job_number = 'JOB-035'
  and status <> 'cancelled';

-- 3. The handed-over lead (Hakki Gulseren) becomes the converted one, dated 19 Dec
update crm_leads
set status              = 'accepted',
    company_name        = 'Gonuc Insaat SPC',
    interested_service  = 'Statutory audit',
    converted_client_id = 'd505a8b0-d38c-4099-9141-defdeb7eb23b',
    converted_at        = '2026-12-19 11:41:16+00',
    estimated_value     = 400
where id = 'e1891af8-30af-4d8b-9ec5-1cd1e01d699f';

-- 4. Remove the duplicate lead Mujtaba added on 19 Dec 15:48 (only once nothing points to it)
delete from crm_leads
where id = '3d68096d-7351-470b-9c33-8c3c6e2ca1af'
  and not exists (select 1 from quotations where lead_id = '3d68096d-7351-470b-9c33-8c3c6e2ca1af');

commit;

-- Result: what Gonuc looks like now
select 'quotation' as what, quote_number as ref, status, approved_at::text as date, lead_id::text as link
from quotations where id = 'eb9ff88d-cfb1-49c8-97a0-997dd9fa1369'
union all
select 'job', job_number, status, created_at::text, quotation_id::text
from client_jobs where client_id = 'd505a8b0-d38c-4099-9141-defdeb7eb23b'
union all
select 'lead', company_name || ' / ' || contact_name, status, converted_at::text, converted_client_id::text
from crm_leads where company_name ilike '%gonuc%'
order by what, ref;
