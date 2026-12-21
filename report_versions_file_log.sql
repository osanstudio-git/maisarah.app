-- =============================================================
-- Maisarah: report versions and the file-open log (6a and 6b)
-- Run once in the Supabase SQL Editor, BEFORE the new app version is used.
-- Safe to run again. It does not delete anything.
--   6a. A file the office shares with the client gets a version (v1) and an issue date.
--       Staff can send a corrected version: it becomes v2, the client is told
--       "Corrected version", and the older file shows "Replaced by v2".
--   6b. Every time someone opens or downloads a client file, it is written down:
--       who, which file, and when. The manager sees the list on the "Who opened files" page.
--       Staff see on a shared work file whether the client has opened it.
--       HR files are not written down here.
-- If client_portal_company.sql is run again, run this file again after it.
-- =============================================================
begin;

-- 6a. Versions ---------------------------------------------------
alter table public.document_files add column if not exists version int;
alter table public.document_files add column if not exists issued_at timestamptz;
alter table public.document_files add column if not exists replaces text;
alter table public.document_files add column if not exists replaced_by text;

-- Files already shared count as the first version, issued when they were saved
update public.document_files
   set version = coalesce(version, 1), issued_at = coalesce(issued_at, created_at)
 where shared and path not like '%/uploads/%' and (version is null or issued_at is null);

-- A file gets its version and issue date the first time it is shared.
-- Only staff set these: a client's own upload never has a version.
create or replace function public.stamp_document_issue()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- Changes made by the database itself (see unlink_document_version) are kept as they are
  if pg_trigger_depth() > 1 then return new; end if;
  if not public.is_office_person(auth.uid()) then
    if tg_op = 'INSERT' then
      new.version := null; new.issued_at := null; new.replaces := null; new.replaced_by := null;
    else
      new.version := old.version; new.issued_at := old.issued_at;
      new.replaces := old.replaces; new.replaced_by := old.replaced_by;
    end if;
    return new;
  end if;
  if new.shared and new.path not like '%/uploads/%' then
    new.version := coalesce(new.version, 1);
    new.issued_at := coalesce(new.issued_at, now());
  end if;
  return new;
end $$;
revoke all on function public.stamp_document_issue() from public, anon, authenticated;
drop trigger if exists stamp_document_issue on public.document_files;
create trigger stamp_document_issue before insert or update on public.document_files
  for each row execute function public.stamp_document_issue();

-- When a version is deleted, the one before it is the latest again
create or replace function public.unlink_document_version()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  update public.document_files set replaced_by = null where replaced_by = old.path;
  update public.document_files set replaces = null where replaces = old.path;
  return null;
end $$;
revoke all on function public.unlink_document_version() from public, anon, authenticated;
drop trigger if exists unlink_document_version on public.document_files;
create trigger unlink_document_version after delete on public.document_files
  for each row execute function public.unlink_document_version();

-- Staff send a corrected version of a shared file. The new file is uploaded first,
-- into the same folder (for a work: jobs/<work>/). It is shared at once.
create or replace function public.share_corrected_version(p_old text, p_new text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  old_file public.document_files;
  folder text;
  v_name text;
  result public.document_files;
begin
  if not public.is_office_person(auth.uid()) then raise exception 'Only staff can send a corrected version'; end if;
  select * into old_file from public.document_files f where f.path = p_old for update;
  if not found or not public.can_change_document(p_old) then raise exception 'file_not_found'; end if;
  if not old_file.shared or old_file.path like '%/uploads/%' then raise exception 'not_shared'; end if;
  if old_file.replaced_by is not null then raise exception 'already_replaced'; end if;

  folder := regexp_replace(p_old, '[^/]*$', '');
  if p_new is null or p_new = p_old or left(p_new, length(folder)) <> folder
     or position('/' in substr(p_new, length(folder) + 1)) > 0 or p_new like '%..%' then
    raise exception 'wrong_place';
  end if;
  if not public.can_add_document(p_new) then raise exception 'wrong_place'; end if;
  if exists (select 1 from public.document_files f where f.path = p_new) then raise exception 'already_saved'; end if;

  v_name := coalesce(nullif(left(trim(coalesce(p_name, '')), 200), ''), old_file.file_name);
  insert into public.document_files (path, client_id, file_name, shared, uploaded_by, version, issued_at, replaces)
  values (p_new, old_file.client_id, v_name, true, auth.uid(), coalesce(old_file.version, 1) + 1, now(), p_old)
  returning * into result;
  update public.document_files set replaced_by = p_new where path = p_old;
  return to_jsonb(result);
end $$;
revoke all on function public.share_corrected_version(text, text, text) from public, anon;
grant execute on function public.share_corrected_version(text, text, text) to authenticated;

-- The client's notice: a corrected version says so
create or replace function public.notify_client_file()
returns trigger language plpgsql security definer set search_path = public
as $$
declare person uuid;
begin
  if not new.shared then return null; end if;
  if tg_op = 'UPDATE' then
    if old.shared then return null; end if;
  end if;
  for person in select public.client_logins(new.client_id) loop
    continue when person = new.uploaded_by;
    if new.replaces is not null then
      insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table)
      values (auth.uid(), person, person, 'Corrected version · نسخة مصححة',
              new.file_name || ' (v' || coalesce(new.version, 2) || ')', 'general', 'document_files');
    else
      insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table)
      values (auth.uid(), person, person, 'New document from Maisarah · مستند جديد من ميسرة', new.file_name, 'general', 'document_files');
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'client file notice: %', sqlerrm;
  return null;
end $$;
revoke all on function public.notify_client_file() from public, anon, authenticated;
drop trigger if exists notify_client_file on public.document_files;
create trigger notify_client_file after insert or update of shared on public.document_files
  for each row execute function public.notify_client_file();

-- 6b. Who opened which file --------------------------------------
create table if not exists public.file_opens (
  id bigint generated always as identity primary key,
  path text not null,
  client_id text,
  file_name text,
  opened_by uuid not null,
  by_client boolean not null,
  how text not null default 'view' check (how in ('view', 'download')),
  opened_at timestamptz not null default now()
);
create index if not exists file_opens_time on public.file_opens (opened_at desc);
create index if not exists file_opens_path on public.file_opens (path, opened_at desc);

-- Only written and read through the functions below
alter table public.file_opens enable row level security;
revoke all on public.file_opens from public, anon, authenticated;

-- Called by the app each time a file is opened or downloaded.
-- Writes nothing when the person may not open the file, or for HR files.
create or replace function public.log_file_open(p_path text, p_how text default 'view')
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_how text := case when p_how = 'download' then 'download' else 'view' end;
begin
  if auth.uid() is null or p_path is null or split_part(p_path, '/', 1) = 'hr_documents' then return; end if;
  if not public.can_read_document(p_path) then return; end if;
  -- The same file opened again within a minute is one opening
  if exists (select 1 from public.file_opens o
              where o.path = p_path and o.opened_by = auth.uid() and o.how = v_how
                and o.opened_at > now() - interval '1 minute') then return; end if;
  insert into public.file_opens (path, client_id, file_name, opened_by, by_client, how)
  values (p_path, public.document_company(p_path),
          coalesce((select f.file_name from public.document_files f where f.path = p_path),
                   regexp_replace(substring(p_path from '[^/]*$'), '^\d+_', '')),
          auth.uid(), not public.is_office_person(auth.uid()), v_how);
end $$;
revoke all on function public.log_file_open(text, text) from public, anon;
grant execute on function public.log_file_open(text, text) to authenticated;

-- The manager's list: who opened what, between two times
create or replace function public.file_open_log(p_from timestamptz, p_to timestamptz)
returns table (id bigint, opened_at timestamptz, path text, file_name text, client_id text, company_name text,
               person_name text, by_client boolean, how text, version int)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_portal(array['manager']) then raise exception 'Only the manager can see this list'; end if;
  return query
  select o.id, o.opened_at, o.path, o.file_name, o.client_id,
         (select to_jsonb(c) ->> 'company_name' from public.clients c where c.id::text = o.client_id),
         public.person_name(o.opened_by), o.by_client, o.how,
         (select f.version from public.document_files f where f.path = o.path)
    from public.file_opens o
   where o.opened_at >= p_from and o.opened_at < p_to
   order by o.opened_at desc, o.id desc
   limit 5000;
end $$;
revoke all on function public.file_open_log(timestamptz, timestamptz) from public, anon;
grant execute on function public.file_open_log(timestamptz, timestamptz) to authenticated;

-- For staff: has the client opened these files? Only files the person may open.
create or replace function public.client_opened(p_paths text[])
returns table (path text, first_opened timestamptz, last_opened timestamptz, times int)
language sql stable security definer set search_path = public
as $$
  select o.path, min(o.opened_at), max(o.opened_at), count(*)::int
    from public.file_opens o
   where o.path = any((coalesce(p_paths, '{}'::text[]))[1:200]) and o.by_client
     and public.is_office_person(auth.uid()) and public.can_read_document(o.path)
   group by o.path;
$$;
revoke all on function public.client_opened(text[]) from public, anon;
grant execute on function public.client_opened(text[]) to authenticated;

commit;

-- Result: files shared with clients that now have a version, how many of them are work files,
-- and how many openings are written down (0 until the new app version is used)
select (select count(*) from public.document_files where version is not null) as shared_files_with_version,
       (select count(*) from public.document_files where version is not null and path like 'jobs/%') as work_files_shared,
       (select count(*) from public.file_opens) as file_opens_logged;
