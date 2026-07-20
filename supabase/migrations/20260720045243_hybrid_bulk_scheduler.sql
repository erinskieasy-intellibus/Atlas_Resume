alter table public.bulk_import_files
  add column if not exists estimated_input_tokens integer not null default 0;

alter table public.bulk_import_queues
  add column if not exists estimated_input_tokens bigint not null default 0;

alter table public.bulk_openai_batches
  add column if not exists estimated_input_tokens bigint not null default 0,
  add column if not exists poll_lease_expires_at timestamptz;

create index if not exists bulk_openai_batches_poll_work_idx
  on public.bulk_openai_batches (poll_lease_expires_at, created_at)
  where status in ('validating', 'in_progress', 'finalizing', 'cancelling', 'completed', 'failed', 'expired', 'cancelled');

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
    estimated_input_tokens = counts.estimated_tokens,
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
      count(*) filter (where status = 'failed')::int failed,
      coalesce(sum(estimated_input_tokens) filter (where status in ('parsed', 'batch_submitted', 'extracted', 'finalizing', 'complete')), 0)::bigint estimated_tokens
    from public.bulk_import_files where queue_id = target_queue_id
  ) counts
  where q.id = target_queue_id
  returning q.import_id into target_import_id;

  if target_import_id is not null then
    perform public.refresh_bulk_import_counts(target_import_id);
  end if;
end;
$$;

drop function if exists public.claim_bulk_files_for_parse(integer);
create function public.claim_bulk_files_for_parse(
  claim_limit integer default 4,
  active_queue_limit integer default 8
)
returns setof public.bulk_import_files
language plpgsql security invoker set search_path = public as $$
begin
  return query
  with active_queues as materialized (
    select q.id, q.created_at
    from public.bulk_import_queues q
    join public.bulk_imports i on i.id = q.import_id
    where q.status not in ('paused', 'deleting', 'deleted', 'cancelled', 'failed', 'complete')
      and not q.pause_requested and not q.delete_requested
      and i.status in ('queued', 'processing')
      and exists (
        select 1 from public.bulk_import_files pending
        where pending.queue_id = q.id
          and (pending.status = 'uploaded' or (pending.status = 'parsing' and pending.lease_expires_at < now()))
      )
    order by q.created_at, q.id
    limit greatest(1, least(active_queue_limit, 64))
  ), ranked as materialized (
    select candidate.id,
      row_number() over (partition by candidate.queue_id order by candidate.created_at, candidate.id) as queue_position,
      active.created_at as queue_created_at
    from public.bulk_import_files candidate
    join active_queues active on active.id = candidate.queue_id
    where candidate.status = 'uploaded'
       or (candidate.status = 'parsing' and candidate.lease_expires_at < now())
  ), claimable as (
    select f.id
    from public.bulk_import_files f
    join ranked r on r.id = f.id
    order by r.queue_position, r.queue_created_at, f.created_at, f.id
    for update of f skip locked
    limit greatest(1, least(claim_limit, 32))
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

drop function if exists public.claim_bulk_queue_for_batch(integer);
create function public.claim_bulk_queue_for_batch(
  max_active_batches integer default 40,
  max_enqueued_tokens bigint default 36000000
)
returns setof public.bulk_import_queues
language plpgsql security invoker set search_path = public as $$
declare
  claimed_queue_id uuid;
  active_batch_count integer;
  active_token_count bigint;
begin
  perform pg_advisory_xact_lock(hashtext('atlas_bulk_batch_scheduler'));

  select count(*)::int, coalesce(sum(reservation.estimated_tokens), 0)::bigint
  into active_batch_count, active_token_count
  from (
    select q.id,
      coalesce((
        select max(b.estimated_input_tokens)
        from public.bulk_openai_batches b
        where b.queue_id = q.id
          and b.status in ('preparing', 'validating', 'in_progress', 'finalizing', 'cancelling', 'completed')
      ), q.estimated_input_tokens, 0) as estimated_tokens
    from public.bulk_import_queues q
    where q.status = 'batch_submitted'
       or exists (
         select 1 from public.bulk_openai_batches b
         where b.queue_id = q.id
           and b.status in ('preparing', 'validating', 'in_progress', 'finalizing', 'cancelling', 'completed')
       )
  ) reservation;

  if active_batch_count >= greatest(1, least(max_active_batches, 100)) then return; end if;

  select q.id into claimed_queue_id
  from public.bulk_import_queues q
  join public.bulk_imports i on i.id = q.import_id
  where q.status = 'ready'
    and not q.pause_requested and not q.delete_requested
    and i.status in ('queued', 'processing')
    and active_token_count + greatest(q.estimated_input_tokens, 1) <= greatest(1, max_enqueued_tokens)
  order by q.created_at, q.id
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

create or replace function public.claim_bulk_batches_for_poll(claim_limit integer default 1)
returns setof public.bulk_openai_batches
language plpgsql security invoker set search_path = public as $$
begin
  return query
  with claimable as (
    select b.id
    from public.bulk_openai_batches b
    where b.status in ('validating', 'in_progress', 'finalizing', 'cancelling', 'completed', 'failed', 'expired', 'cancelled')
      and b.openai_batch_id is not null
      and (b.poll_lease_expires_at is null or b.poll_lease_expires_at < now())
    order by b.created_at, b.id
    for update of b skip locked
    limit greatest(1, least(claim_limit, 10))
  )
  update public.bulk_openai_batches b
  set poll_lease_expires_at = now() + interval '3 minutes'
  from claimable c
  where b.id = c.id
  returning b.*;
end;
$$;

revoke all on function public.claim_bulk_files_for_parse(integer, integer) from public, anon, authenticated;
revoke all on function public.claim_bulk_queue_for_batch(integer, bigint) from public, anon, authenticated;
revoke all on function public.claim_bulk_batches_for_poll(integer) from public, anon, authenticated;
grant execute on function public.claim_bulk_files_for_parse(integer, integer) to service_role;
grant execute on function public.claim_bulk_queue_for_batch(integer, bigint) to service_role;
grant execute on function public.claim_bulk_batches_for_poll(integer) to service_role;
