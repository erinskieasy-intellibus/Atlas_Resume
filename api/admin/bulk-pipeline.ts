import { requireAdminUser } from "../lib/auth.js";
import { loadBulkPipelineSettings } from "../lib/bulkPipeline.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";
import { createSupabaseAdmin } from "../lib/supabaseAdmin.js";

const ACTIVE_BATCH_STATUSES = new Set(["preparing", "validating", "in_progress", "finalizing", "cancelling", "completed"]);
const STAGES = ["parse", "submit", "poll", "finalize"] as const;

type Stage = typeof STAGES[number];
type WorkerRun = {
  stage: string;
  status: string;
  config_version: number;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  result: Record<string, unknown> | null;
  error_message: string | null;
};

const numericResult = (run: WorkerRun, key: string) => Number(run.result?.[key] || 0);

const buildHistory = (runs: WorkerRun[]) => {
  const bucketMs = 2 * 60 * 1000;
  const end = Math.ceil(Date.now() / bucketMs) * bucketMs;
  const buckets = Array.from({ length: 30 }, (_, index) => ({
    at: new Date(end - (29 - index) * bucketMs).toISOString(),
    parsed: 0,
    submitted: 0,
    ingested: 0,
    finalized: 0,
    failed: 0
  }));
  for (const run of runs) {
    const timestamp = new Date(run.finished_at || run.started_at).getTime();
    const index = Math.floor((timestamp - (end - 30 * bucketMs)) / bucketMs);
    if (index < 0 || index >= buckets.length) continue;
    buckets[index].parsed += run.stage === "parse" ? numericResult(run, "parsed") : 0;
    buckets[index].submitted += run.stage === "submit" ? numericResult(run, "submitted") : 0;
    buckets[index].ingested += run.stage === "poll" ? numericResult(run, "ingested") : 0;
    buckets[index].finalized += run.stage === "finalize" ? numericResult(run, "finalized") : 0;
    buckets[index].failed += numericResult(run, "failed") + (run.status === "failed" ? 1 : 0);
  }
  return buckets;
};

const countStatus = (client: ReturnType<typeof createSupabaseAdmin>["client"], status: string) =>
  client.from("bulk_import_files").select("id", { count: "exact", head: true }).eq("status", status);

export async function GET(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;
  const { client } = createSupabaseAdmin();
  try {
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const now = new Date().toISOString();
    const [settings, runsResponse, activeRunsResponse, queuesResponse, batchesResponse, uploaded, parsing, parsed, extracted, finalizing, failed] = await Promise.all([
      loadBulkPipelineSettings(client),
      client.from("bulk_worker_runs").select("stage, status, config_version, started_at, finished_at, duration_ms, result, error_message").gte("started_at", since).order("started_at"),
      client.from("bulk_worker_runs").select("stage, config_version, started_at, lease_expires_at").eq("status", "running").gt("lease_expires_at", now),
      client.from("bulk_import_queues").select("id, status").neq("status", "deleted"),
      client.from("bulk_openai_batches").select("queue_id, status, request_count, request_completed, request_failed, estimated_input_tokens, submitted_at, completed_at").order("created_at", { ascending: false }).limit(1000),
      countStatus(client, "uploaded"),
      countStatus(client, "parsing"),
      countStatus(client, "parsed"),
      countStatus(client, "extracted"),
      countStatus(client, "finalizing"),
      countStatus(client, "failed")
    ]);
    const firstError = runsResponse.error || activeRunsResponse.error || queuesResponse.error || batchesResponse.error || uploaded.error || parsing.error || parsed.error || extracted.error || finalizing.error || failed.error;
    if (firstError) throw firstError;
    const runs = (runsResponse.data || []) as WorkerRun[];
    const activeRuns = activeRunsResponse.data || [];
    const queues = queuesResponse.data || [];
    const batches = batchesResponse.data || [];
    const activeBatches = batches.filter((batch) => ACTIVE_BATCH_STATUSES.has(batch.status));
    const activeWorkerCounts = Object.fromEntries(STAGES.map((stage) => [stage, activeRuns.filter((run) => run.stage === stage).length]));
    const stageMetrics = Object.fromEntries(STAGES.map((stage) => {
      const recent = runs.filter((run) => run.stage === stage);
      const completed = recent.filter((run) => run.status === "complete" && run.duration_ms !== null);
      return [stage, {
        activeWorkers: activeWorkerCounts[stage] || 0,
        configVersion: Math.max(0, ...recent.map((run) => Number(run.config_version || 0))),
        completedRuns: completed.length,
        failedRuns: recent.filter((run) => run.status === "failed").length,
        averageDurationMs: completed.length ? Math.round(completed.reduce((total, run) => total + Number(run.duration_ms || 0), 0) / completed.length) : 0
      }];
    }));
    const queueCounts = queues.reduce<Record<string, number>>((counts, queue) => ({ ...counts, [queue.status]: (counts[queue.status] || 0) + 1 }), {});
    return json({
      settings,
      applied: settings.version > 0 && settings.lastDispatchedVersion >= settings.version,
      stages: stageMetrics,
      backlog: {
        parse: Number(uploaded.count || 0) + Number(parsing.count || 0),
        submit: Number(parsed.count || 0),
        poll: activeBatches.length,
        finalize: Number(extracted.count || 0) + Number(finalizing.count || 0),
        failed: Number(failed.count || 0)
      },
      queues: {
        total: queues.length,
        parsing: queueCounts.parsing || 0,
        ready: queueCounts.ready || 0,
        processing: (queueCounts.processing || 0) + (queueCounts.batch_submitted || 0),
        finalizing: queueCounts.finalizing || 0,
        complete: queueCounts.complete || 0
      },
      openai: {
        activeBatches: activeBatches.length,
        activeQueues: new Set(activeBatches.map((batch) => batch.queue_id)).size,
        queuedTokens: activeBatches.reduce((total, batch) => total + Number(batch.estimated_input_tokens || 0), 0),
        requestsCompleted: batches.reduce((total, batch) => total + Number(batch.request_completed || 0), 0),
        requestsFailed: batches.reduce((total, batch) => total + Number(batch.request_failed || 0), 0),
        byStatus: batches.reduce<Record<string, number>>((counts, batch) => ({ ...counts, [batch.status]: (counts[batch.status] || 0) + 1 }), {})
      },
      history: buildHistory(runs),
      generatedAt: now
    });
  } catch (error) {
    return serverError(error, "bulk_pipeline_dashboard");
  }
}

const integerField = (body: Record<string, unknown>, key: string, minimum: number, maximum: number, target: Record<string, unknown>, column: string) => {
  if (!(key in body)) return;
  const value = Number(body[key]);
  if (!Number.isInteger(value) || value < minimum || value > maximum) throw new Error(`${key} must be an integer from ${minimum.toLocaleString()} to ${maximum.toLocaleString()}.`);
  target[column] = value;
};

export async function POST(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;
  try {
    const body = await request.json() as Record<string, unknown>;
    const { client } = createSupabaseAdmin();
    const current = await loadBulkPipelineSettings(client);
    const update: Record<string, unknown> = { version: current.version + 1, updated_by: user.id };
    integerField(body, "uploadConcurrency", 0, 64, update, "upload_concurrency");
    integerField(body, "uploadQueueWindow", 1, 32, update, "upload_queue_window");
    integerField(body, "parseWorkers", 0, 128, update, "parse_workers");
    integerField(body, "parseClaimLimit", 1, 32, update, "parse_claim_limit");
    integerField(body, "parseQueueWindow", 1, 64, update, "parse_queue_window");
    integerField(body, "submitWorkers", 0, 64, update, "submit_workers");
    integerField(body, "pollWorkers", 0, 40, update, "poll_workers");
    integerField(body, "pollClaimLimit", 1, 10, update, "poll_claim_limit");
    integerField(body, "finalizeWorkers", 0, 64, update, "finalize_workers");
    integerField(body, "finalizeClaimLimit", 1, 32, update, "finalize_claim_limit");
    integerField(body, "maxActiveBatches", 1, 500, update, "max_active_batches");
    integerField(body, "maxBatchEnqueuedTokens", 100_000, 1_000_000_000, update, "max_batch_enqueued_tokens");
    for (const [key, column] of [["parseEnabled", "parse_enabled"], ["submitEnabled", "submit_enabled"], ["pollEnabled", "poll_enabled"], ["finalizeEnabled", "finalize_enabled"]] as const) {
      if (key in body) {
        if (typeof body[key] !== "boolean") return badRequest(`${key} must be true or false.`);
        update[column] = body[key];
      }
    }
    if (Object.keys(update).length === 2) return badRequest("No pipeline settings were supplied.");
    const { data, error } = await client.from("bulk_pipeline_settings").update(update).eq("id", 1).eq("version", current.version).select("*").maybeSingle();
    if (error) throw error;
    if (!data) return json({ error: "The configuration changed while you were editing it. Refresh and try again." }, { status: 409 });
    return json({ settings: await loadBulkPipelineSettings(client), applied: false });
  } catch (error) {
    if (error instanceof Error && /must be an integer/.test(error.message)) return badRequest(error.message);
    return serverError(error, "bulk_pipeline_update");
  }
}

export default { fetch(request: Request) { return request.method === "GET" ? GET(request) : request.method === "POST" ? POST(request) : methodNotAllowed(["GET", "POST"]); } };
