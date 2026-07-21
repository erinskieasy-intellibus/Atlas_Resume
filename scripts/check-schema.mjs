import { readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const root = process.cwd();

const parseEnv = async () => {
  const env = await readFile(join(root, ".env.local"), "utf8");

  for (const line of env.split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const [key, ...rest] = line.split("=");
    process.env[key.trim()] = rest.join("=").trim();
  }
};

const run = async () => {
  await parseEnv();

  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    ssl: {
      rejectUnauthorized: false
    }
  });

  await client.connect();

  try {
    const candidates = await client.query("select to_regclass('public.candidates') as table_name");
    const jobPostings = await client.query("select to_regclass('public.job_postings') as table_name");
    const fieldConfig = await client.query("select count(*)::int as total from public.resume_field_config");
    const users = await client.query("select to_regclass('public.users') as table_name");
    const usersTable = users.rows[0].table_name;
    const admins = usersTable
      ? await client.query("select count(*)::int as total from public.users where is_admin = true")
      : null;
    const bucket = await client.query("select count(*)::int as total from storage.buckets where id = 'resumes'");
    const queues = await client.query("select to_regclass('public.bulk_import_queues') as table_name");
    const parseClaim = await client.query("select to_regprocedure('public.claim_bulk_files_for_parse(integer,integer)') as function_name");
    const finalizeClaim = await client.query("select to_regprocedure('public.claim_bulk_files_for_finalize(integer)') as function_name");
    const batchClaim = await client.query("select to_regprocedure('public.claim_bulk_queue_for_batch(integer,bigint)') as function_name");
    const pollClaim = await client.query("select to_regprocedure('public.claim_bulk_batches_for_poll(integer)') as function_name");
    const pipelineSettings = await client.query("select to_regclass('public.bulk_pipeline_settings') as table_name");
    const workerRuns = await client.query("select to_regclass('public.bulk_worker_runs') as table_name");
    const sourceFileConstraint = await client.query("select count(*)::int as total from pg_indexes where schemaname = 'public' and indexname = 'candidates_source_file_id_key'");

    console.log(`candidates_table=${candidates.rows[0].table_name ?? "missing"}`);
    console.log(`job_postings_table=${jobPostings.rows[0].table_name ?? "missing"}`);
    console.log(`field_config_rows=${fieldConfig.rows[0].total}`);
    console.log(`users_table=${usersTable ?? "missing"}`);
    console.log(`admin_users=${admins?.rows[0].total ?? "missing"}`);
    console.log(`resume_bucket_rows=${bucket.rows[0].total}`);
    console.log(`bulk_import_queues_table=${queues.rows[0].table_name ?? "missing"}`);
    console.log(`parse_claim_function=${parseClaim.rows[0].function_name ?? "missing"}`);
    console.log(`finalize_claim_function=${finalizeClaim.rows[0].function_name ?? "missing"}`);
    console.log(`batch_claim_function=${batchClaim.rows[0].function_name ?? "missing"}`);
    console.log(`poll_claim_function=${pollClaim.rows[0].function_name ?? "missing"}`);
    console.log(`bulk_pipeline_settings_table=${pipelineSettings.rows[0].table_name ?? "missing"}`);
    console.log(`bulk_worker_runs_table=${workerRuns.rows[0].table_name ?? "missing"}`);
    console.log(`candidate_source_file_unique_indexes=${sourceFileConstraint.rows[0].total}`);
  } finally {
    await client.end();
  }
};

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
