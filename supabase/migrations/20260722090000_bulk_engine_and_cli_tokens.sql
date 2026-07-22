alter table public.bulk_pipeline_settings
  add column if not exists engine_mode text not null default 'off'
    check (engine_mode in ('off', 'running', 'draining')),
  add column if not exists engine_started_at timestamptz,
  add column if not exists engine_stopped_at timestamptz,
  add column if not exists drain_requested_at timestamptz;

create table if not exists public.bulk_cli_tokens (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  token_prefix text not null,
  token_hash text not null unique,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  constraint bulk_cli_tokens_expiry_check check (expires_at is null or expires_at > created_at)
);

create index if not exists bulk_cli_tokens_active_idx
  on public.bulk_cli_tokens (token_hash)
  where revoked_at is null;

alter table public.bulk_cli_tokens enable row level security;
revoke all on table public.bulk_cli_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.bulk_cli_tokens to service_role;

drop policy if exists "service role can manage bulk CLI tokens" on public.bulk_cli_tokens;
create policy "service role can manage bulk CLI tokens"
on public.bulk_cli_tokens for all to service_role
using (true) with check (true);

comment on table public.bulk_cli_tokens is 'Hashed, revocable credentials for the downloadable bulk-import CLI. Raw tokens are never stored.';
