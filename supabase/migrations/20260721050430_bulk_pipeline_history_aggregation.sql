create or replace function public.get_bulk_pipeline_history()
returns table (
  at timestamptz,
  parsed bigint,
  submitted bigint,
  ingested bigint,
  finalized bigint,
  failed bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select to_timestamp(ceil(extract(epoch from statement_timestamp()) / 120) * 120) as end_at
  ), buckets as (
    select generate_series(
      bounds.end_at - interval '28 minutes',
      bounds.end_at,
      interval '2 minutes'
    ) as at
    from bounds
  ), recent_runs as (
    select
      worker.stage,
      worker.status,
      worker.result,
      coalesce(worker.finished_at, worker.started_at) as event_at
    from public.bulk_worker_runs worker
    cross join bounds
    where worker.started_at >= bounds.end_at - interval '36 minutes'
      and worker.started_at < bounds.end_at
  )
  select
    bucket.at,
    coalesce(sum(coalesce((run.result ->> 'parsed')::bigint, 0))
      filter (where run.stage = 'parse'), 0)::bigint as parsed,
    coalesce(sum(coalesce((run.result ->> 'submitted')::bigint, 0))
      filter (where run.stage = 'submit'), 0)::bigint as submitted,
    coalesce(sum(coalesce((run.result ->> 'ingested')::bigint, 0))
      filter (where run.stage = 'poll'), 0)::bigint as ingested,
    coalesce(sum(coalesce((run.result ->> 'finalized')::bigint, 0))
      filter (where run.stage = 'finalize'), 0)::bigint as finalized,
    coalesce(sum(
      coalesce((run.result ->> 'failed')::bigint, 0)
      + case when run.status = 'failed' then 1 else 0 end
    ), 0)::bigint as failed
  from buckets bucket
  left join recent_runs run
    on run.event_at >= bucket.at - interval '2 minutes'
   and run.event_at < bucket.at
  group by bucket.at
  order by bucket.at;
$$;

create or replace function public.get_bulk_pipeline_stage_metrics()
returns table (
  stage text,
  config_version bigint,
  completed_runs bigint,
  failed_runs bigint,
  average_duration_ms bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with stages(stage) as (
    values ('parse'::text), ('submit'::text), ('poll'::text), ('finalize'::text)
  )
  select
    stages.stage,
    coalesce(max(worker.config_version), 0)::bigint as config_version,
    count(*) filter (where worker.status = 'complete')::bigint as completed_runs,
    count(*) filter (where worker.status = 'failed')::bigint as failed_runs,
    coalesce(round(avg(worker.duration_ms)
      filter (where worker.status = 'complete' and worker.duration_ms is not null)), 0)::bigint
      as average_duration_ms
  from stages
  left join public.bulk_worker_runs worker
    on worker.stage = stages.stage
   and worker.started_at >= statement_timestamp() - interval '1 hour'
  group by stages.stage;
$$;

revoke all on function public.get_bulk_pipeline_history() from public, anon, authenticated;
revoke all on function public.get_bulk_pipeline_stage_metrics() from public, anon, authenticated;
grant execute on function public.get_bulk_pipeline_history() to service_role;
grant execute on function public.get_bulk_pipeline_stage_metrics() to service_role;
