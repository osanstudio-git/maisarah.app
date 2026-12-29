-- Red Perfume: two client rows for one company.
-- KEEP  01818c38-...  "The red perfume trading SPC"  CR 1624219  (8 Dec)
-- MERGE a4a8cfed-...  "The Red Perfume trading Spc"  no CR       (9 Dec)  -> has 1 job, nothing else
-- Moves everything from the copy to the kept client, then removes the empty copy.
-- If another table still points at the copy, the delete fails and NOTHING is changed (safe).
-- Safe to run again.

begin;

update client_jobs set client_id = '01818c38-7237-41f0-936b-ba6666ec1ea0' where client_id = 'a4a8cfed-a165-4ab7-8afb-c5488a17f7ab';
update services    set client_id = '01818c38-7237-41f0-936b-ba6666ec1ea0' where client_id = 'a4a8cfed-a165-4ab7-8afb-c5488a17f7ab';
update dsr_entries set client_id = '01818c38-7237-41f0-936b-ba6666ec1ea0' where client_id = 'a4a8cfed-a165-4ab7-8afb-c5488a17f7ab';
update quotations  set client_id = '01818c38-7237-41f0-936b-ba6666ec1ea0' where client_id = 'a4a8cfed-a165-4ab7-8afb-c5488a17f7ab';
update crm_leads   set converted_client_id = '01818c38-7237-41f0-936b-ba6666ec1ea0' where converted_client_id = 'a4a8cfed-a165-4ab7-8afb-c5488a17f7ab';

delete from clients where id = 'a4a8cfed-a165-4ab7-8afb-c5488a17f7ab';

commit;

-- Result: one client left, with the job
select c.company_name, c.cr_number, c.created_at::date as created, c.id,
       (select string_agg(j.job_number || ' | ' || coalesce(j.status::text, ''), ', ')
          from client_jobs j where j.client_id = c.id) as jobs
from clients c
where c.company_name ilike '%red perfume%';
