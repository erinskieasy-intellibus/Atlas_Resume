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
OPENAI_MAX_ACTIVE_BATCHES=40
OPENAI_MAX_BATCH_ENQUEUED_TOKENS=36000000
BULK_PARSE_WORKERS=32
BULK_PARSE_CLAIM_LIMIT=4
BULK_PARSE_QUEUE_WINDOW=8
BULK_SUBMIT_WORKERS=16
BULK_POLL_WORKERS=8
BULK_POLL_CLAIM_LIMIT=1
BULK_FINALIZE_WORKERS=16
BULK_FINALIZE_CLAIM_LIMIT=8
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

`SUPABASE_SERVICE_ROLE_KEY` must never be exposed in the browser. It is only read inside Vercel serverless functions and the owner-operated local bulk uploader.

## Durable folder-queue bulk upload

The owner-operated CLI turns every PDF-containing subfolder into a durable queue. Queue and file state live in Supabase, so uploads resume after interruption and Vercel processing continues after the terminal closes. Uploading and parsing use bounded eight-queue windows so early folders reach OpenAI quickly without starving neighboring queues. OpenAI extraction admission defaults to 40 active batches and an estimated 36 million enqueued tokens.

The Admin Console now includes separate **Pipeline dashboard** and **Worker controls** pages. Live settings in `public.bulk_pipeline_settings` control upload concurrency, parsing workers and claims, queue windows, OpenAI submission/polling, finalization, active batch admission, and the queued-token ceiling. Saving increments a configuration version; the dashboard confirms when the production cron has loaded that version. The `BULK_*` and `OPENAI_MAX_*` environment variables remain deployment-safe fallbacks only when the settings table is unavailable. Worker runs are retained for 48 hours in `public.bulk_worker_runs` to power active-worker validation and throughput charts.

Start a fresh Admin Upload import with a dry run:

```powershell
npm run bulk-upload -- "D:\Resumes" --dry-run
```

Start the real upload. If `--import-id` is omitted, the CLI uses the reserved `Admin Upload` job and the first admin user to create an import:

```powershell
npm run bulk-upload -- "D:\Resumes"
```

Resume an existing import or reopen its console without scanning local files:

```powershell
npm run bulk-upload -- "D:\Resumes" --import-id "<import-id>"
npm run bulk-upload -- --watch-only --import-id "<import-id>"
```

The console uses an in-place alternate screen instead of filling terminal scrollback. Use Left/Right to browse up to 60 recent snapshots and `L` to return to live state; live collection continues while history is open. It also displays desired/active workers and configuration acknowledgement. Upload concurrency follows the Admin Console live setting: increasing it starts more local transfers and setting it to zero safely drains active transfers. The console supports queue selection, pause/resume, failed-file retry, two-key deletion confirmation, and failure synchronization. Queue deletion removes its candidates, database file rows, OpenAI files, and Supabase Storage objects while preserving local source PDFs. Server-side failures are copied on the next CLI sync into `_failed/<stage>/<queue>/`; `_failed` is excluded from future scans. Local failure manifests are written to `.atlas-bulk-upload/` and excluded from Git. The service-role and OpenAI keys stay only in `.env.local` and must never be committed.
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
