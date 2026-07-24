alter table public.job_postings
add column if not exists is_internal boolean not null default false;

update public.job_postings
set is_internal = true
where lower(trim(title)) = 'admin upload';

create index if not exists job_postings_public_visibility_idx
on public.job_postings (status, is_internal);
