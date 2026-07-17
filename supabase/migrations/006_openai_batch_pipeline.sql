alter table public.bulk_import_files drop constraint if exists bulk_import_files_status_check;
alter table public.bulk_import_files add constraint bulk_import_files_status_check
check (status in ('pending_upload', 'uploaded', 'parsing', 'parsed', 'batch_submitted', 'extracted', 'finalizing', 'complete', 'failed', 'cancelled'));

alter table public.bulk_import_files add column if not exists text_path text;
alter table public.bulk_import_files add column if not exists extracted_profile jsonb;

create table if not exists public.bulk_openai_batches (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.bulk_imports(id) on delete cascade,
  openai_batch_id text unique,
  openai_input_file_id text,
  openai_output_file_id text,
  status text not null default 'preparing',
  request_count integer not null default 0,
  error_message text,
  submitted_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.bulk_import_files add column if not exists openai_batch_local_id uuid references public.bulk_openai_batches(id) on delete set null;
create index if not exists bulk_openai_batches_status_idx on public.bulk_openai_batches(status, created_at);
drop trigger if exists bulk_openai_batches_set_updated_at on public.bulk_openai_batches;
create trigger bulk_openai_batches_set_updated_at before update on public.bulk_openai_batches for each row execute function public.set_updated_at();
alter table public.bulk_openai_batches enable row level security;
drop policy if exists "service role can manage bulk openai batches" on public.bulk_openai_batches;
create policy "service role can manage bulk openai batches" on public.bulk_openai_batches for all to service_role using (true) with check (true);
grant select, insert, update, delete on public.bulk_openai_batches to service_role;
