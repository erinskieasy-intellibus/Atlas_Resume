alter table public.job_postings
add column if not exists work_arrangement text,
add column if not exists employment_type text;

alter table public.job_postings
add constraint job_postings_work_arrangement_check
check (work_arrangement is null or work_arrangement in ('remote', 'hybrid', 'in-office'));

alter table public.job_postings
add constraint job_postings_employment_type_check
check (employment_type is null or employment_type in ('full-time', 'part-time', 'contract', 'temporary', 'internship'));
