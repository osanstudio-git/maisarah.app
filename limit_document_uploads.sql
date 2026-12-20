-- The app refuses documents larger than 25 MB, but only in the browser.
-- This sets the same limit on the server for the private "documents" storage.
-- Files already saved are not changed. Safe to run more than once.

update storage.buckets
set file_size_limit = 26214400   -- 25 MB
where id = 'documents';

-- Should show one row with 25
select id, file_size_limit / 1048576 as limit_mb from storage.buckets where id = 'documents';
