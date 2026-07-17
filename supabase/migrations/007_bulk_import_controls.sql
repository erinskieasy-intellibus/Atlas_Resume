alter table public.bulk_imports drop constraint if exists bulk_imports_status_check;
alter table public.bulk_imports add constraint bulk_imports_status_check
check (status in ('uploading', 'queued', 'processing', 'complete', 'paused', 'deleting', 'deleted', 'cancelled', 'failed'));

alter table public.bulk_imports add column if not exists deleted_at timestamptz;
alter table public.bulk_imports add column if not exists deleted_by uuid references public.users(id) on delete set null;
alter table public.bulk_imports add column if not exists deletion_error text;

alter table public.bulk_import_files drop constraint if exists bulk_import_files_status_check;
alter table public.bulk_import_files add constraint bulk_import_files_status_check
check (status in ('pending_upload', 'uploaded', 'parsing', 'parsed', 'batch_submitted', 'extracted', 'finalizing', 'paused', 'complete', 'failed', 'cancelled'));
alter table public.bulk_import_files add column if not exists relative_path text;
alter table public.bulk_import_files add column if not exists paused_from_status text;
alter table public.bulk_import_files add column if not exists pause_requested boolean not null default false;

alter table public.candidates add column if not exists source_import_id uuid references public.bulk_imports(id) on delete set null;
create index if not exists candidates_source_import_id_idx on public.candidates(source_import_id);

alter table public.bulk_openai_batches add column if not exists request_completed integer not null default 0;
alter table public.bulk_openai_batches add column if not exists request_failed integer not null default 0;

create or replace function public.refresh_bulk_import_counts(target_import_id uuid)
returns void language sql security invoker set search_path = public as $$
  update public.bulk_imports i set
    total_files = s.total,
    uploaded_files = s.uploaded,
    completed_files = s.completed,
    failed_files = s.failed,
    status = case
      when i.status in ('paused', 'deleting', 'deleted', 'cancelled', 'failed') then i.status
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
