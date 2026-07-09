# Atlas Resumes

Atlas Resumes is a Vite + React + TypeScript prototype for AI-assisted resume intake and semantic candidate search. The frontend calls Vercel serverless functions in `/api`; OpenAI and Supabase secrets stay server-side.

## What It Does

- Require either a valid open job-specific intake link or Google sign-in before resume upload.
- Block anonymous generic resume intake; every submitted resume must be tied to a real open job posting.
- Upload PDF, DOCX, TXT, or Markdown resumes.
- Extract structured candidate details with OpenAI.
- Let a candidate or reviewer correct the extracted profile before saving.
- Store the original resume in a private Supabase Storage bucket.
- Store structured profile data plus a `pgvector` embedding in Supabase.
- Search candidates with natural-language prompts such as “find senior management candidates”.

## Environment

Copy `.env.example` to `.env.local` for local testing and set the same values in Vercel Project Settings for production:

```bash
OPENAI_API_KEY=sk-proj-your-key
OPENAI_EXTRACTION_MODEL=gpt-4.1-mini
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_RESUME_BUCKET=resumes
SUPABASE_DB_PASSWORD=your-db-password
DATABASE_URL=postgresql://postgres:your-db-password@db.your-project-ref.supabase.co:5432/postgres
GOOGLE_CLIENT_ID=your-google-oauth-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
AUTH_SESSION_SECRET=generate-a-long-random-secret
APP_BASE_URL=https://your-production-domain.com
TURNSTILE_SITE_KEY=your-cloudflare-turnstile-site-key
TURNSTILE_SECRET_KEY=your-cloudflare-turnstile-secret-key
```

`SUPABASE_SERVICE_ROLE_KEY` must never be exposed in the browser. It is only read inside Vercel serverless functions.
`GOOGLE_CLIENT_SECRET` and `AUTH_SESSION_SECRET` are also server-only Vercel environment variables.
`TURNSTILE_SECRET_KEY` is server-only; `TURNSTILE_SITE_KEY` is returned by `/api/captcha-config` so the browser can render the public applicant verification widget.

Google OAuth is handled directly by Vercel serverless functions, not Supabase Auth. In Google Cloud, configure this authorized redirect URI:

```text
https://your-production-domain.com/api/auth/google/callback
```

After the first Google login creates a row in `public.users`, set `is_admin = true` for the account that should manage the Admin Console.

## Supabase Setup

Run the SQL files in `supabase/migrations/` in order, or use `npm run db:migrate` with `DATABASE_URL` set. They create:

- private `resumes` Storage bucket
- `public.candidates` table
- `embedding vector(1536)` column for `text-embedding-3-small`
- HNSW cosine index
- `match_candidates` RPC used by `/api/search`
- `public.resume_field_config` table for the Admin Console field toggles
- `public.users` table with `is_admin` for Google-authenticated admin control
- `public.job_postings` table and required `candidates.job_posting_id` for job-specific application links

## Commands

```bash
npm install
npm run build
npm run db:migrate
npm run db:check
npm run dev
```

`npm run dev` starts a Vite UI preview. To exercise the same `/api` serverless route shape used in production, run:

```bash
npm run dev:vercel
```

That command uses `npx vercel dev --listen 5173` without pinning the Vercel CLI into the project dependency tree.
