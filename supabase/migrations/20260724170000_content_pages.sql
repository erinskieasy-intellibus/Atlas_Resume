create table if not exists public.content_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (char_length(slug) between 2 and 100 and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 1 and 160),
  summary text not null default '' check (char_length(summary) <= 500),
  body_markdown text not null default '' check (char_length(body_markdown) <= 100000),
  content_type text not null check (content_type in ('legal', 'support')),
  constraint content_pages_legal_slug_check check (
    content_type <> 'legal'
    or slug in ('privacy-policy', 'terms-of-use', 'cookie-policy')
  ),
  sort_order integer not null default 0 check (sort_order between 0 and 100000),
  published boolean not null default false,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists content_pages_published_type_order_idx
  on public.content_pages (content_type, sort_order, title)
  where published = true;

drop trigger if exists content_pages_set_updated_at on public.content_pages;
create trigger content_pages_set_updated_at
before update on public.content_pages
for each row execute function public.set_updated_at();

alter table public.content_pages enable row level security;

revoke all on table public.content_pages from public, anon, authenticated;
grant select, insert, update, delete on table public.content_pages to service_role;

drop policy if exists "service role can manage content pages" on public.content_pages;
create policy "service role can manage content pages"
on public.content_pages
for all
to service_role
using (true)
with check (true);

insert into public.content_pages
  (slug, title, summary, body_markdown, content_type, sort_order, published)
values
  (
    'support-getting-started',
    'Getting started with Atlas Resume',
    'Learn the basic workflow for browsing jobs, applying, and reviewing a resume profile.',
    E'## Welcome to Atlas Resume\n\nUse this Help Center to learn how to browse open positions, submit a resume, and review the profile created from your application.\n\n## Browse open positions\n\nChoose **Careers** in the footer to see the jobs that are currently accepting applications.\n\n## Apply with your resume\n\nOpen a position, choose **Easy Apply**, and upload a supported PDF, DOCX, TXT, or Markdown file. Review the extracted information before confirming your profile.\n\n## Need more guidance?\n\nAn administrator can expand this Help Center with step-by-step articles and YouTube walkthroughs.',
    'support',
    10,
    true
  ),
  (
    'privacy-policy',
    'Privacy Policy',
    'How Atlas Resume collects, uses, and protects information.',
    E'Atlas Resume processes information you provide when you use the service, including account details, job application information, and resume content.\n\n## Information we collect\n\nWe may collect your name, contact information, employment history, education, skills, uploaded files, account information, and technical information needed to operate and secure the service.\n\n## How we use information\n\nWe use this information to provide resume processing and recruiting workflows, maintain and secure the service, troubleshoot problems, and improve the user experience.\n\n## Service providers\n\nWe may use trusted service providers to host the application, store data, process documents, and provide related infrastructure. They receive information only as needed to perform those services.\n\n## Retention and security\n\nWe retain information for as long as reasonably necessary to provide the service, meet operational requirements, and comply with applicable obligations. We use reasonable administrative and technical safeguards, but no system can guarantee absolute security.\n\n## Your choices\n\nYou may contact the organization operating Atlas Resume to ask about access, correction, or deletion options that may apply to your information.\n\n## Changes\n\nThis policy may be updated from time to time. The page update date indicates the latest revision.',
    'legal',
    10,
    true
  ),
  (
    'terms-of-use',
    'Terms of Use',
    'The baseline terms that apply when using Atlas Resume.',
    E'By using Atlas Resume, you agree to use the service lawfully and in accordance with these terms.\n\n## Permitted use\n\nYou may use Atlas Resume to browse available opportunities, submit application materials, and use features made available to your account. You are responsible for ensuring that the information you submit is accurate and that you have the right to provide it.\n\n## Prohibited activity\n\nYou may not attempt to disrupt the service, bypass access controls, gain unauthorized access, upload malicious content, misuse another person''s information, or use the service in violation of applicable law.\n\n## Availability\n\nThe service may change, be suspended, or become unavailable from time to time. Features and job postings may be updated or removed without notice.\n\n## No guarantee\n\nAtlas Resume does not guarantee employment, candidate selection, uninterrupted availability, or that automated processing will be error-free. Users should review important information before relying on it.\n\n## Limitation\n\nTo the extent permitted by law, the organization operating Atlas Resume is not liable for indirect, incidental, special, or consequential losses arising from use of the service.\n\n## Changes\n\nThese terms may be revised periodically. Continued use after an update indicates acceptance of the revised terms.',
    'legal',
    20,
    true
  ),
  (
    'cookie-policy',
    'Cookie Policy',
    'How Atlas Resume uses cookies and similar browser storage.',
    E'Atlas Resume uses cookies and similar browser storage where needed to operate, secure, and remember aspects of the service.\n\n## Essential cookies\n\nEssential cookies may keep you signed in, protect authentication flows, remember security checks, and maintain application state. Disabling them may prevent parts of the service from working.\n\n## Preferences\n\nBrowser storage may remember interface preferences or account hints so that the service is easier to use on a later visit.\n\n## Security services\n\nSecurity providers may set or read cookies needed to distinguish legitimate traffic and protect forms from automated abuse.\n\n## Managing cookies\n\nYou can remove or block cookies using your browser settings. Some Atlas Resume features may no longer function correctly if essential cookies are blocked.\n\n## Changes\n\nThis policy may be updated when the service or its supporting technologies change.',
    'legal',
    30,
    true
  )
on conflict (slug) do nothing;
