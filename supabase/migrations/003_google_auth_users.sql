create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,
  email text not null,
  full_name text,
  avatar_url text,
  is_admin boolean not null default false,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists users_email_idx on public.users (email);
create index if not exists users_is_admin_idx on public.users (is_admin);

drop trigger if exists users_set_updated_at on public.users;
create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

alter table public.users enable row level security;

drop policy if exists "service role can manage users" on public.users;
create policy "service role can manage users"
on public.users
for all
to service_role
using (true)
with check (true);

drop policy if exists "service role can manage candidates" on public.candidates;
create policy "service role can manage candidates"
on public.candidates
for all
to service_role
using (true)
with check (true);

drop policy if exists "service role can manage resume field config" on public.resume_field_config;
create policy "service role can manage resume field config"
on public.resume_field_config
for all
to service_role
using (true)
with check (true);

grant select, insert, update, delete on public.users to service_role;
grant select, insert, update, delete on public.candidates to service_role;
grant select, insert, update, delete on public.resume_field_config to service_role;
grant execute on all functions in schema public to service_role;
