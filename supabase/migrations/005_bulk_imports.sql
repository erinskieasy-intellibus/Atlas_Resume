create table if not exists public.bulk_imports (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.users(id) on delete restrict,
  job_posting_id uuid not null references public.job_postings(id) on delete restrict,
  status text not null default 'uploading' check (status in ('uploading', 'queued', 'processing', 'complete', 'paused', 'cancelled', 'failed')),
  total_files integer not null default 0,
  uploaded_files integer not null default 0,
  completed_files integer not null default 0,
  failed_files integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bulk_import_files (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.bulk_imports(id) on delete cascade,
  candidate_id uuid references public.candidates(id) on delete set null,
  original_name text not null,
  object_path text not null unique,
  mime_type text,
  size_bytes bigint not null,
  checksum_sha256 text,
  status text not null default 'pending_upload' check (status in ('pending_upload', 'uploaded', 'processing', 'complete', 'failed', 'cancelled')),
  phase text,
  error_message text,
  attempt_count integer not null default 0,
  lease_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bulk_imports_created_at_idx on public.bulk_imports (created_at desc);
create index if not exists bulk_import_files_import_status_idx on public.bulk_import_files (import_id, status);
create index if not exists bulk_import_files_work_idx on public.bulk_import_files (status, lease_expires_at, created_at);

drop trigger if exists bulk_imports_set_updated_at on public.bulk_imports;
create trigger bulk_imports_set_updated_at before update on public.bulk_imports
for each row execute function public.set_updated_at();
drop trigger if exists bulk_import_files_set_updated_at on public.bulk_import_files;
create trigger bulk_import_files_set_updated_at before update on public.bulk_import_files
for each row execute function public.set_updated_at();

alter table public.bulk_imports enable row level security;
alter table public.bulk_import_files enable row level security;
drop policy if exists "service role can manage bulk imports" on public.bulk_imports;
create policy "service role can manage bulk imports" on public.bulk_imports for all to service_role using (true) with check (true);
drop policy if exists "service role can manage bulk import files" on public.bulk_import_files;
create policy "service role can manage bulk import files" on public.bulk_import_files for all to service_role using (true) with check (true);
grant select, insert, update, delete on public.bulk_imports to service_role;
grant select, insert, update, delete on public.bulk_import_files to service_role;

create or replace function public.refresh_bulk_import_counts(target_import_id uuid)
returns void language sql security invoker set search_path = public as $$
  update public.bulk_imports i set
    total_files = s.total,
    uploaded_files = s.uploaded,
    completed_files = s.completed,
    failed_files = s.failed,
    status = case
      when s.total > 0 and s.completed + s.failed = s.total then 'complete'
      when s.uploaded > 0 and i.status in ('uploading', 'queued') then 'processing'
      else i.status
    end
  from (
    select count(*)::int total,
      count(*) filter (where status <> 'pending_upload')::int uploaded,
      count(*) filter (where status = 'complete')::int completed,
      count(*) filter (where status = 'failed')::int failed
    from public.bulk_import_files where import_id = target_import_id
  ) s where i.id = target_import_id;
$$;
grant execute on function public.refresh_bulk_import_counts(uuid) to service_role;
