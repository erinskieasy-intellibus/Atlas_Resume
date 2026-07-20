create table if not exists public.bulk_import_queues (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.bulk_imports(id) on delete cascade,
  folder_name text not null,
  relative_path text not null,
  status text not null default 'pending_upload' check (status in (
    'pending_upload', 'uploading', 'queued', 'parsing', 'ready',
    'batch_submitted', 'processing', 'finalizing', 'paused', 'complete',
    'deleting', 'deleted', 'cancelled', 'failed'
  )),
  upload_complete boolean not null default false,
  pause_requested boolean not null default false,
  delete_requested boolean not null default false,
  total_files integer not null default 0,
  uploaded_files integer not null default 0,
  parsed_files integer not null default 0,
  completed_files integer not null default 0,
  failed_files integer not null default 0,
  retry_count integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (import_id, relative_path)
);

create index if not exists bulk_import_queues_status_idx
  on public.bulk_import_queues (status, created_at);
create index if not exists bulk_import_queues_import_idx
  on public.bulk_import_queues (import_id, relative_path);

drop trigger if exists bulk_import_queues_set_updated_at on public.bulk_import_queues;
create trigger bulk_import_queues_set_updated_at
before update on public.bulk_import_queues
for each row execute function public.set_updated_at();

alter table public.bulk_import_queues enable row level security;
drop policy if exists "service role can manage bulk import queues" on public.bulk_import_queues;
create policy "service role can manage bulk import queues"
on public.bulk_import_queues for all to service_role using (true) with check (true);
grant select, insert, update, delete on public.bulk_import_queues to service_role;

alter table public.bulk_import_files
  add column if not exists queue_id uuid references public.bulk_import_queues(id) on delete cascade,
  add column if not exists failure_stage text,
  add column if not exists next_retry_at timestamptz;

alter table public.bulk_openai_batches
  add column if not exists queue_id uuid references public.bulk_import_queues(id) on delete cascade,
  add column if not exists attempt integer not null default 1;

alter table public.candidates
  add column if not exists source_file_id uuid references public.bulk_import_files(id) on delete set null,
  add column if not exists source_queue_id uuid references public.bulk_import_queues(id) on delete set null;

-- Preserve pre-queue imports long enough for a controlled cleanup or migration.
insert into public.bulk_import_queues (
  import_id, folder_name, relative_path, status, upload_complete,
  total_files, uploaded_files, completed_files, failed_files
)
select id, 'Legacy import', '__legacy__',
  case when status = 'deleted' then 'deleted'
       when status = 'deleting' then 'deleting'
       when status = 'paused' then 'paused'
       when status = 'complete' then 'complete'
       else 'processing' end,
  true, total_files, uploaded_files, completed_files, failed_files
from public.bulk_imports
on conflict (import_id, relative_path) do nothing;

update public.bulk_import_files f
set queue_id = q.id
from public.bulk_import_queues q
where f.queue_id is null and q.import_id = f.import_id and q.relative_path = '__legacy__';

update public.bulk_openai_batches b
set queue_id = q.id
from public.bulk_import_queues q
where b.queue_id is null and q.import_id = b.import_id and q.relative_path = '__legacy__';

update public.candidates c
set source_file_id = f.id, source_queue_id = f.queue_id
from public.bulk_import_files f
where f.candidate_id = c.id and c.source_file_id is null;

alter table public.bulk_import_files alter column queue_id set not null;
alter table public.bulk_openai_batches alter column queue_id set not null;

create index if not exists bulk_import_files_queue_status_idx
  on public.bulk_import_files (queue_id, status, created_at);
create index if not exists bulk_openai_batches_queue_idx
  on public.bulk_openai_batches (queue_id, created_at);
create index if not exists candidates_source_queue_id_idx
  on public.candidates (source_queue_id);
create unique index if not exists candidates_source_file_id_key
  on public.candidates (source_file_id) where source_file_id is not null;
create unique index if not exists bulk_openai_batches_one_active_per_queue
  on public.bulk_openai_batches (queue_id)
  where status in ('preparing', 'validating', 'in_progress', 'finalizing', 'cancelling', 'completed');

create or replace function public.refresh_bulk_queue_counts(target_queue_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare
  target_import_id uuid;
begin
  update public.bulk_import_queues q set
    total_files = counts.total,
    uploaded_files = counts.uploaded,
    parsed_files = counts.parsed,
    completed_files = counts.completed,
    failed_files = counts.failed,
    status = case
      when q.status in ('paused', 'deleting', 'deleted', 'cancelled', 'failed') then q.status
      when counts.total > 0 and counts.completed + counts.failed = counts.total then 'complete'
      when exists (
        select 1 from public.bulk_openai_batches b
        where b.queue_id = q.id and b.status in ('preparing', 'validating', 'in_progress', 'finalizing', 'cancelling', 'completed')
      ) then 'processing'
      when counts.finalizing > 0 then 'finalizing'
      when q.upload_complete and counts.ready + counts.failed + counts.completed = counts.total and counts.ready > 0 then 'ready'
      when q.upload_complete then 'parsing'
      when counts.uploaded > 0 then 'uploading'
      else 'pending_upload'
    end
  from (
    select count(*)::int total,
      count(*) filter (where status <> 'pending_upload' and not (status = 'failed' and failure_stage = 'upload'))::int uploaded,
      count(*) filter (where status in ('parsed', 'batch_submitted', 'extracted', 'finalizing', 'complete'))::int parsed,
      count(*) filter (where status = 'parsed')::int ready,
      count(*) filter (where status in ('extracted', 'finalizing'))::int finalizing,
      count(*) filter (where status = 'complete')::int completed,
      count(*) filter (where status = 'failed')::int failed
    from public.bulk_import_files where queue_id = target_queue_id
  ) counts
  where q.id = target_queue_id
  returning q.import_id into target_import_id;

  if target_import_id is not null then
    perform public.refresh_bulk_import_counts(target_import_id);
  end if;
end;
$$;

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
      count(*) filter (where status <> 'pending_upload' and not (status = 'failed' and failure_stage = 'upload'))::int uploaded,
      count(*) filter (where status = 'complete')::int completed,
      count(*) filter (where status = 'failed')::int failed
    from public.bulk_import_files where import_id = target_import_id
  ) s where i.id = target_import_id;
$$;

create or replace function public.claim_bulk_files_for_parse(claim_limit integer default 6)
returns setof public.bulk_import_files
language plpgsql security invoker set search_path = public as $$
begin
  return query
  with claimable as (
    select f.id
    from public.bulk_import_files f
    join public.bulk_import_queues q on q.id = f.queue_id
    join public.bulk_imports i on i.id = f.import_id
    where (
      f.status = 'uploaded'
      or (f.status = 'parsing' and f.lease_expires_at < now())
    )
      and q.status not in ('paused', 'deleting', 'deleted', 'cancelled', 'failed')
      and not q.pause_requested and not q.delete_requested
      and i.status in ('queued', 'processing')
    order by f.created_at
    for update of f skip locked
    limit greatest(1, least(claim_limit, 100))
  )
  update public.bulk_import_files f set
    status = 'parsing',
    phase = 'download',
    lease_expires_at = now() + interval '10 minutes',
    error_message = null,
    failure_stage = null
  from claimable c
  where f.id = c.id
  returning f.*;
end;
$$;

create or replace function public.claim_bulk_files_for_finalize(claim_limit integer default 8)
returns setof public.bulk_import_files
language plpgsql security invoker set search_path = public as $$
begin
  return query
  with claimable as (
    select f.id
    from public.bulk_import_files f
    join public.bulk_import_queues q on q.id = f.queue_id
    join public.bulk_imports i on i.id = f.import_id
    where (
      f.status = 'extracted'
      or (f.status = 'finalizing' and f.lease_expires_at < now())
    )
      and q.status not in ('paused', 'deleting', 'deleted', 'cancelled', 'failed')
      and not q.pause_requested and not q.delete_requested
      and i.status in ('queued', 'processing')
    order by f.created_at
    for update of f skip locked
    limit greatest(1, least(claim_limit, 100))
  )
  update public.bulk_import_files f set
    status = 'finalizing',
    phase = 'embedding',
    lease_expires_at = now() + interval '10 minutes',
    error_message = null,
    failure_stage = null
  from claimable c
  where f.id = c.id
  returning f.*;
end;
$$;

create or replace function public.claim_bulk_queue_for_batch(max_active_batches integer default 40)
returns setof public.bulk_import_queues
language plpgsql security invoker set search_path = public as $$
declare
  claimed_queue_id uuid;
begin
  -- Serialize admission control so concurrent Vercel workers cannot overshoot the cap.
  perform pg_advisory_xact_lock(hashtext('atlas_bulk_batch_scheduler'));
  if (
    select count(*)
    from public.bulk_import_queues q
    where q.status = 'batch_submitted'
       or exists (
         select 1 from public.bulk_openai_batches b
         where b.queue_id = q.id
           and b.status in ('preparing', 'validating', 'in_progress', 'finalizing', 'cancelling', 'completed')
       )
  ) >= greatest(1, least(max_active_batches, 100)) then
    return;
  end if;

  select q.id into claimed_queue_id
  from public.bulk_import_queues q
  join public.bulk_imports i on i.id = q.import_id
  where q.status = 'ready'
    and not q.pause_requested and not q.delete_requested
    and i.status in ('queued', 'processing')
  order by q.created_at
  for update of q skip locked
  limit 1;

  if claimed_queue_id is null then return; end if;
  return query
  update public.bulk_import_queues q
  set status = 'batch_submitted', last_error = null
  where q.id = claimed_queue_id and q.status = 'ready'
  returning q.*;
end;
$$;

revoke all on function public.refresh_bulk_queue_counts(uuid) from public, anon, authenticated;
revoke all on function public.claim_bulk_files_for_parse(integer) from public, anon, authenticated;
revoke all on function public.claim_bulk_files_for_finalize(integer) from public, anon, authenticated;
revoke all on function public.claim_bulk_queue_for_batch(integer) from public, anon, authenticated;
grant execute on function public.refresh_bulk_queue_counts(uuid) to service_role;
grant execute on function public.claim_bulk_files_for_parse(integer) to service_role;
grant execute on function public.claim_bulk_files_for_finalize(integer) to service_role;
grant execute on function public.claim_bulk_queue_for_batch(integer) to service_role;
