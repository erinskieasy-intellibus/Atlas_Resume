create extension if not exists vector;
create extension if not exists pgcrypto;

insert into storage.buckets (id, name, public)
values ('resumes', 'resumes', false)
on conflict (id) do nothing;

create table if not exists public.candidates (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text,
  phone text,
  headline text,
  current_title text,
  seniority text,
  years_experience numeric,
  location text,
  desired_roles text[] not null default '{}',
  industries text[] not null default '{}',
  skills jsonb not null default '[]'::jsonb,
  management_scope jsonb not null default '{}'::jsonb,
  education jsonb not null default '[]'::jsonb,
  certifications text[] not null default '{}',
  links jsonb not null default '[]'::jsonb,
  summary text,
  extraction_notes text[] not null default '{}',
  extracted_profile jsonb not null,
  search_document text not null,
  embedding vector(1536) not null,
  resume_bucket text not null default 'resumes',
  resume_path text not null,
  resume_file_name text,
  resume_mime_type text,
  resume_size bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists candidates_created_at_idx on public.candidates (created_at desc);
create index if not exists candidates_seniority_idx on public.candidates (seniority);
create index if not exists candidates_embedding_idx
  on public.candidates using hnsw (embedding vector_cosine_ops);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists candidates_set_updated_at on public.candidates;
create trigger candidates_set_updated_at
before update on public.candidates
for each row execute function public.set_updated_at();

create or replace function public.match_candidates(
  query_embedding vector(1536),
  match_threshold float default 0.2,
  match_count int default 8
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
    candidates.created_at,
    1 - (candidates.embedding <=> query_embedding) as similarity
  from public.candidates
  where 1 - (candidates.embedding <=> query_embedding) >= match_threshold
  order by candidates.embedding <=> query_embedding
  limit match_count;
$$;

alter table public.candidates enable row level security;

drop policy if exists "service role can manage candidates" on public.candidates;
create policy "service role can manage candidates"
on public.candidates
for all
using (auth.role() = 'service_role')
with check (auth.role() = 'service_role');
