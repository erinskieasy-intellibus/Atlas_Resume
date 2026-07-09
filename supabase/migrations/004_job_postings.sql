create table if not exists public.job_postings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  short_description text not null default '',
  external_post_url text,
  status text not null default 'open' check (status in ('draft', 'open', 'closed', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists job_postings_status_idx on public.job_postings (status);
create index if not exists job_postings_created_at_idx on public.job_postings (created_at desc);

drop trigger if exists job_postings_set_updated_at on public.job_postings;
create trigger job_postings_set_updated_at
before update on public.job_postings
for each row execute function public.set_updated_at();

alter table public.job_postings enable row level security;

drop policy if exists "service role can manage job postings" on public.job_postings;
create policy "service role can manage job postings"
on public.job_postings
for all
to service_role
using (true)
with check (true);

grant select, insert, update, delete on public.job_postings to service_role;

alter table public.candidates
add column if not exists job_posting_id uuid references public.job_postings(id) on delete restrict;

create index if not exists candidates_job_posting_id_idx on public.candidates (job_posting_id);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'candidates_job_posting_id_required'
      and conrelid = 'public.candidates'::regclass
  ) then
    alter table public.candidates
    add constraint candidates_job_posting_id_required
    check (job_posting_id is not null) not valid;
  end if;
end;
$$;

drop function if exists public.match_candidates(vector(1536), float, int);

create or replace function public.match_candidates(
  query_embedding vector(1536),
  match_threshold float default 0.2,
  match_count int default 8,
  filter_job_posting_id uuid default null
)
returns table (
  id uuid,
  full_name text,
  headline text,
  current_title text,
  seniority text,
  years_experience numeric,
  location text,
  email text,
  phone text,
  desired_roles text[],
  industries text[],
  skills jsonb,
  management_scope jsonb,
  education jsonb,
  certifications text[],
  extracted_profile jsonb,
  resume_file_name text,
  resume_path text,
  job_posting_id uuid,
  job_title text,
  created_at timestamptz,
  similarity float
)
language sql
stable
as $$
  select
    candidates.id,
    candidates.full_name,
    candidates.headline,
    candidates.current_title,
    candidates.seniority,
    candidates.years_experience,
    candidates.location,
    candidates.email,
    candidates.phone,
    candidates.desired_roles,
    candidates.industries,
    candidates.skills,
    candidates.management_scope,
    candidates.education,
    candidates.certifications,
    candidates.extracted_profile,
    candidates.resume_file_name,
    candidates.resume_path,
    candidates.job_posting_id,
    job_postings.title as job_title,
    candidates.created_at,
    1 - (candidates.embedding <=> query_embedding) as similarity
  from public.candidates
  left join public.job_postings on job_postings.id = candidates.job_posting_id
  where 1 - (candidates.embedding <=> query_embedding) >= match_threshold
    and (filter_job_posting_id is null or candidates.job_posting_id = filter_job_posting_id)
  order by candidates.embedding <=> query_embedding
  limit match_count;
$$;

grant execute on all functions in schema public to service_role;
