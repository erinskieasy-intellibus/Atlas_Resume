create table if not exists public.bulk_pipeline_settings (
  id smallint primary key default 1 check (id = 1),
  version bigint not null default 1,
  upload_concurrency integer check (upload_concurrency between 0 and 64),
  upload_queue_window integer check (upload_queue_window between 1 and 32),
  parse_enabled boolean,
  parse_workers integer check (parse_workers between 0 and 128),
  parse_claim_limit integer check (parse_claim_limit between 1 and 32),
  parse_queue_window integer check (parse_queue_window between 1 and 64),
  submit_enabled boolean,
  submit_workers integer check (submit_workers between 0 and 64),
  poll_enabled boolean,
  poll_workers integer check (poll_workers between 0 and 40),
  poll_claim_limit integer check (poll_claim_limit between 1 and 10),
  finalize_enabled boolean,
  finalize_workers integer check (finalize_workers between 0 and 64),
  finalize_claim_limit integer check (finalize_claim_limit between 1 and 32),
  max_active_batches integer check (max_active_batches between 1 and 500),
  max_batch_enqueued_tokens bigint check (max_batch_enqueued_tokens between 100000 and 1000000000),
  last_dispatched_version bigint not null default 0,
  last_dispatched_at timestamptz,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.bulk_pipeline_settings (id) values (1)
on conflict (id) do nothing;

drop trigger if exists bulk_pipeline_settings_set_updated_at on public.bulk_pipeline_settings;
create trigger bulk_pipeline_settings_set_updated_at
before update on public.bulk_pipeline_settings
for each row execute function public.set_updated_at();

create table if not exists public.bulk_worker_runs (
  id uuid primary key default gen_random_uuid(),
  stage text not null check (stage in ('parse', 'submit', 'poll', 'finalize', 'cleanup_queue', 'cleanup_import')),
  status text not null default 'running' check (status in ('running', 'complete', 'failed')),
  config_version bigint not null,
  started_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  lease_expires_at timestamptz not null default (now() + interval '6 minutes'),
  finished_at timestamptz,
  duration_ms integer,
  result jsonb,
  error_message text
);

create index if not exists bulk_worker_runs_history_idx
  on public.bulk_worker_runs (started_at desc, stage);

create index if not exists bulk_worker_runs_active_idx
  on public.bulk_worker_runs (stage, lease_expires_at)
  where status = 'running';

alter table public.bulk_pipeline_settings enable row level security;
alter table public.bulk_worker_runs enable row level security;

drop policy if exists "service role can manage bulk pipeline settings" on public.bulk_pipeline_settings;
create policy "service role can manage bulk pipeline settings"
on public.bulk_pipeline_settings for all to service_role
using (true) with check (true);

drop policy if exists "service role can manage bulk worker runs" on public.bulk_worker_runs;
create policy "service role can manage bulk worker runs"
on public.bulk_worker_runs for all to service_role
using (true) with check (true);

revoke all on table public.bulk_pipeline_settings from public, anon, authenticated;
revoke all on table public.bulk_worker_runs from public, anon, authenticated;
grant select, insert, update, delete on public.bulk_pipeline_settings to service_role;
grant select, insert, update, delete on public.bulk_worker_runs to service_role;
