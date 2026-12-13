-- =============================================================
-- Maisarah: Documents
-- Run once in the Supabase SQL Editor. Safe to run again.
--   * the "documents" files become private: no public links
--   * company files: the manager and Client Relations (CRM) see all; other
--     staff only their own clients (assigned to them, or they have a job)
--   * HR files: only the manager and HR
--   * a client sees their own uploads and the files staff share with them
--   * no client can change or delete a file
-- =============================================================
begin;

alter table public.clients add column if not exists common_documents jsonb default '[]'::jsonb;
alter table public.services add column if not exists job_documents jsonb default '[]'::jsonb;

-- Real file names, and which files the client may see
create table if not exists public.document_files (
  path text primary key,
  client_id text not null,
  file_name text not null,
  shared boolean not null default false,
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists document_files_client on public.document_files (client_id);

-- Who is who --------------------------------------------------
create or replace function public.is_office_person(person uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = person
      and (p.role::text = any(array['manager','hr','accountant','employee','department_head','crm','sales','b2b_coordinator'])
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?|
              array['manager','hr','accountant','employee','department_head','crm','sales','b2b_coordinator'])
  );
$$;

create or replace function public.sees_all_clients(person uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = person
      and (p.role::text in ('manager','crm')
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| array['manager','crm'])
  );
$$;

create or replace function public.is_hr_person(person uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = person
      and (p.role::text in ('manager','hr')
           or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| array['manager','hr'])
  );
$$;

create or replace function public.client_records_of(person uuid)
returns text[] language sql stable security definer set search_path = public
as $$
  select case when public.is_office_person(person) then '{}'::text[] else array(
    select c.id::text from public.clients c
     where to_jsonb(c) ->> 'portal_user_id' = person::text
        or to_jsonb(c) ->> 'user_id' = person::text
        or c.id::text = person::text
    union
    select m.client_id::text from public.business_club_members m
     where m.user_id = person and m.client_id is not null
  ) end;
$$;

-- The signed-in client's own company record
create or replace function public.my_client_record()
returns text language sql stable security definer set search_path = public
as $$
  select coalesce((public.client_records_of(auth.uid()))[1], auth.uid()::text);
$$;

create or replace function public.can_see_company(client text)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.sees_all_clients(auth.uid())
      or (public.is_office_person(auth.uid()) and (
            exists (select 1 from public.clients c
                     where c.id::text = client and to_jsonb(c) ->> 'assigned_employee_id' = auth.uid()::text)
         or exists (select 1 from public.services s
                     where s.client_id::text = client and to_jsonb(s) ->> 'employee_id' = auth.uid()::text)));
$$;

-- The companies listed on the signed-in person's Documents page
create or replace function public.document_companies()
returns setof text language sql stable security definer set search_path = public
as $$
  select c.id::text from public.clients c where public.can_see_company(c.id::text);
$$;

-- Which company a stored file belongs to (empty for HR files)
create or replace function public.document_company(path text)
returns text language plpgsql stable security definer set search_path = public
as $$
declare
  first text := split_part(path, '/', 1);
  second text := split_part(path, '/', 2);
begin
  if first = 'hr_documents' then return null; end if;
  if first = 'companies' then return second; end if;
  if first = 'jobs' then
    return (select s.client_id::text from public.services s where s.id::text = second);
  end if;
  -- Older uploads sit in a folder named after the client record or the client's login
  if exists (select 1 from public.clients c where c.id::text = first) then return first; end if;
  if first ~ '^[0-9a-fA-F-]{36}$' then return (public.client_records_of(first::uuid))[1]; end if;
  return null;
end $$;

-- Is this file in one of the signed-in client's own folders?
create or replace function public.is_my_client_folder(path text)
returns boolean language sql stable security definer set search_path = public
as $$
  select not public.is_office_person(auth.uid()) and (
        split_part(path, '/', 1) = auth.uid()::text
     -- a login with no company record uses its own id
     or coalesce(public.document_company(path) = auth.uid()::text, false)
     or (split_part(path, '/', 1) = 'companies' and split_part(path, '/', 2) = auth.uid()::text)
     or coalesce(public.document_company(path) = any(public.client_records_of(auth.uid())), false));
$$;

create or replace function public.can_read_document(path text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare
  first text := split_part(path, '/', 1);
  company text;
begin
  if auth.uid() is null then return false; end if;
  if first = 'hr_documents' then return public.is_hr_person(auth.uid()); end if;
  company := public.document_company(path);

  if public.is_office_person(auth.uid()) then
    return public.sees_all_clients(auth.uid())
        or coalesce(public.can_see_company(company), false)
        or (first = 'jobs' and exists (select 1 from public.services s
              where s.id::text = split_part(path, '/', 2) and to_jsonb(s) ->> 'employee_id' = auth.uid()::text));
  end if;

  -- A client: own uploads, older own folder, and what was shared with them
  if not public.is_my_client_folder(path) then return false; end if;
  if first = 'companies' and split_part(path, '/', 3) = 'uploads' then return true; end if;
  if first not in ('companies', 'jobs') then return true; end if;
  return exists (select 1 from public.document_files f where f.path = can_read_document.path and f.shared);
end $$;

create or replace function public.can_add_document(path text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then return false; end if;
  if public.is_office_person(auth.uid()) then return public.can_read_document(path); end if;
  -- A client can only add to the uploads folder
  return public.is_my_client_folder(path) and (
       (split_part(path, '/', 1) = 'companies' and split_part(path, '/', 3) = 'uploads')
    or (split_part(path, '/', 1) = auth.uid()::text and split_part(path, '/', 2) = 'uploads'));
end $$;

create or replace function public.can_change_document(path text)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_office_person(auth.uid()) and public.can_read_document(path);
$$;

-- Lists of documents: changed one entry at a time, so two people do not overwrite each other
create or replace function public.set_company_document(client text, doc jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare result jsonb;
begin
  if not public.can_see_company(client) then raise exception 'You do not look after this client'; end if;
  update public.clients c set common_documents =
      coalesce((select jsonb_agg(d) from jsonb_array_elements(coalesce(c.common_documents, '[]'::jsonb)) d
                 where d ->> 'key' is distinct from doc ->> 'key'), '[]'::jsonb) || jsonb_build_array(doc)
   where c.id::text = client returning c.common_documents into result;
  if result is null then raise exception 'Company not found'; end if;
  return result;
end $$;

create or replace function public.remove_company_document(client text, doc_key text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare result jsonb;
begin
  if not public.can_see_company(client) then raise exception 'You do not look after this client'; end if;
  update public.clients c set common_documents =
      coalesce((select jsonb_agg(d) from jsonb_array_elements(coalesce(c.common_documents, '[]'::jsonb)) d
                 where d ->> 'key' is distinct from doc_key), '[]'::jsonb)
   where c.id::text = client returning c.common_documents into result;
  if result is null then raise exception 'Company not found'; end if;
  return result;
end $$;

create or replace function public.add_job_document(job text, doc jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare result jsonb;
begin
  if not public.can_change_document('jobs/' || job || '/x') then raise exception 'You do not look after this work'; end if;
  update public.services s set job_documents = coalesce(s.job_documents, '[]'::jsonb) || jsonb_build_array(doc)
   where s.id::text = job returning s.job_documents into result;
  if result is null then raise exception 'Work not found'; end if;
  return result;
end $$;

create or replace function public.remove_job_document(job text, doc_id text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare result jsonb;
begin
  if not public.can_change_document('jobs/' || job || '/x') then raise exception 'You do not look after this work'; end if;
  update public.services s set job_documents =
      coalesce((select jsonb_agg(d) from jsonb_array_elements(coalesce(s.job_documents, '[]'::jsonb)) d
                 where d ->> 'id' is distinct from doc_id), '[]'::jsonb)
   where s.id::text = job returning s.job_documents into result;
  if result is null then raise exception 'Work not found'; end if;
  return result;
end $$;

-- Security of the file list ------------------------------------
alter table public.document_files enable row level security;
do $$
declare r record;
begin
  for r in select policyname from pg_policies
           where schemaname = 'public' and tablename = 'document_files' and permissive = 'PERMISSIVE'
  loop
    execute format('drop policy %I on public.document_files', r.policyname);
  end loop;
end $$;
create policy "sec: read" on public.document_files for select to authenticated using (public.can_read_document(path));
create policy "sec: add" on public.document_files for insert to authenticated
  with check (public.can_add_document(path) and uploaded_by = auth.uid()
              and client_id = coalesce(public.document_company(path), client_id));
create policy "sec: change" on public.document_files for update to authenticated
  using (public.can_change_document(path)) with check (public.can_change_document(path));
create policy "sec: delete" on public.document_files for delete to authenticated using (public.can_change_document(path));

-- Security of the files ----------------------------------------
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
on conflict (id) do update set public = false;

drop policy if exists "Public Documents Access" on storage.objects;
drop policy if exists "Authenticated Upload to Documents" on storage.objects;
drop policy if exists "Authenticated Update Documents" on storage.objects;
drop policy if exists "Authenticated Delete from Documents" on storage.objects;
drop policy if exists "sec: documents read" on storage.objects;
drop policy if exists "sec: documents add" on storage.objects;
drop policy if exists "sec: documents change" on storage.objects;
drop policy if exists "sec: documents delete" on storage.objects;
drop policy if exists "sec: documents only allowed read" on storage.objects;
drop policy if exists "sec: documents only allowed add" on storage.objects;
drop policy if exists "sec: documents only allowed change" on storage.objects;
drop policy if exists "sec: documents only allowed delete" on storage.objects;

create policy "sec: documents read" on storage.objects for select to authenticated using (bucket_id = 'documents');
create policy "sec: documents add" on storage.objects for insert to authenticated with check (bucket_id = 'documents');
create policy "sec: documents change" on storage.objects for update to authenticated
  using (bucket_id = 'documents') with check (bucket_id = 'documents');
create policy "sec: documents delete" on storage.objects for delete to authenticated using (bucket_id = 'documents');
-- These limit every rule above, and any older open rule
create policy "sec: documents only allowed read" on storage.objects as restrictive for select to public
  using (bucket_id <> 'documents' or public.can_read_document(name));
create policy "sec: documents only allowed add" on storage.objects as restrictive for insert to public
  with check (bucket_id <> 'documents' or public.can_add_document(name));
create policy "sec: documents only allowed change" on storage.objects as restrictive for update to public
  using (bucket_id <> 'documents' or public.can_change_document(name))
  with check (bucket_id <> 'documents' or public.can_change_document(name));
create policy "sec: documents only allowed delete" on storage.objects as restrictive for delete to public
  using (bucket_id <> 'documents' or public.can_change_document(name));

-- Activity log: files added and deleted --------------------------
create or replace function public.log_document()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  r record;
  company text;
  actor text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  -- Company papers and work files are already logged with the company or the work
  if r.path like '%/common/%' or r.path like 'jobs/%' then return r; end if;
  select to_jsonb(c) ->> 'company_name' into company from public.clients c where c.id::text = r.client_id;
  select coalesce(nullif(to_jsonb(p) ->> 'full_name', ''), p.email) into actor from public.profiles p where p.id = auth.uid();
  insert into public.activity_log (user_name, description_en, description_ar, area, actor_id, record_table, record_id)
  values (coalesce(actor, 'System'),
    'File ' || case when tg_op = 'DELETE' then 'deleted: ' else 'added: ' end || r.file_name || ' — ' || coalesce(company, ''),
    case when tg_op = 'DELETE' then 'حذف ملف: ' else 'إضافة ملف: ' end || r.file_name || ' — ' || coalesce(company, ''),
    'other', auth.uid(), 'document_files', r.client_id);
  return r;
exception when others then
  -- A problem in the log must never stop the work
  raise warning 'document log: %', sqlerrm;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists log_document on public.document_files;
create trigger log_document after insert or delete on public.document_files
  for each row execute function public.log_document();

notify pgrst, 'reload schema';

commit;

select 'Documents are private and ready' as result;
