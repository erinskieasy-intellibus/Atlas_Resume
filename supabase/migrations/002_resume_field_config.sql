create table if not exists public.resume_field_config (
  field_key text primary key,
  label text not null,
  group_name text not null,
  value_type text not null check (value_type in ('string', 'number', 'list', 'objectList', 'select', 'textarea')),
  enabled boolean not null default true,
  required boolean not null default false,
  review_order int not null default 100,
  helper_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists resume_field_config_order_idx
  on public.resume_field_config (review_order, field_key);

drop trigger if exists resume_field_config_set_updated_at on public.resume_field_config;
create trigger resume_field_config_set_updated_at
before update on public.resume_field_config
for each row execute function public.set_updated_at();

insert into public.resume_field_config (
  field_key,
  label,
  group_name,
  value_type,
  enabled,
  required,
  review_order,
  helper_text
)
values
  ('fullName', 'Full name', 'Identity', 'string', true, true, 10, 'Candidate name shown on search results.'),
  ('currentTitle', 'Current title', 'Identity', 'string', true, false, 20, 'Most recent or current role.'),
  ('email', 'Email', 'Contact', 'string', true, false, 30, 'Primary email address.'),
  ('phone', 'Phone', 'Contact', 'string', true, false, 40, 'Primary phone number.'),
  ('location', 'Location', 'Contact', 'string', true, false, 50, 'City, country, or remote preference visible in the resume.'),
  ('seniority', 'Seniority', 'Role', 'select', true, false, 60, 'Normalized seniority bucket.'),
  ('yearsExperience', 'Years experience', 'Role', 'number', true, false, 70, 'Estimated years of professional experience.'),
  ('headline', 'Headline', 'Role', 'string', true, false, 80, 'Short candidate positioning line.'),
  ('desiredRoles', 'Desired roles', 'Role', 'list', true, false, 90, 'Roles the candidate appears suited for.'),
  ('industries', 'Industries', 'Role', 'list', true, false, 100, 'Industry experience visible from the resume.'),
  ('managementScope.functions', 'Managed functions', 'Management', 'list', true, false, 110, 'Business functions led by the candidate.'),
  ('managementScope.regions', 'Regions', 'Management', 'list', true, false, 120, 'Geographies or markets managed.'),
  ('managementScope.peopleManaged', 'People managed', 'Management', 'string', true, false, 130, 'Team size or reporting scope.'),
  ('managementScope.budget', 'Budget scope', 'Management', 'string', true, false, 140, 'P&L, budget, or revenue responsibility.'),
  ('summary', 'Candidate summary', 'Narrative', 'textarea', true, false, 150, 'Concise profile summary for recruiter review.'),
  ('certifications', 'Certifications', 'Credentials', 'list', true, false, 160, 'Certifications, licenses, or credentials.'),
  ('skills', 'Skills', 'Evidence', 'objectList', true, false, 170, 'Skill tags with evidence from the resume.'),
  ('experience', 'Experience', 'Evidence', 'objectList', true, false, 180, 'Recent roles, companies, and highlights.'),
  ('education', 'Education', 'Credentials', 'objectList', true, false, 190, 'Degrees and institutions.'),
  ('links', 'Links', 'Contact', 'objectList', false, false, 200, 'LinkedIn, portfolio, or profile links.')
on conflict (field_key) do update
set
  label = excluded.label,
  group_name = excluded.group_name,
  value_type = excluded.value_type,
  review_order = excluded.review_order,
  helper_text = excluded.helper_text;

alter table public.resume_field_config enable row level security;

drop policy if exists "service role can manage resume field config" on public.resume_field_config;
create policy "service role can manage resume field config"
on public.resume_field_config
for all
using (auth.role() = 'service_role')
with check (auth.role() = 'service_role');
