import { json, unauthorized } from "../lib/http.js";
import { createSupabaseAdmin } from "../lib/supabaseAdmin.js";
import { loadBulkPipelineSettings } from "../lib/bulkPipeline.js";

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return unauthorized("Invalid cron credential.");
  const origin = process.env.APP_BASE_URL?.replace(/\/$/, "") || new URL(request.url).origin;
  const secret = process.env.BULK_WORKER_SECRET;
  if (!secret) throw new Error("Missing required environment variable: BULK_WORKER_SECRET");
  const { client } = createSupabaseAdmin();
  const config = await loadBulkPipelineSettings(client);
  if (config.engineMode === "off") return json({ engineMode: "off", dispatched: 0, requested: 0, configVersion: config.version });

  const count = (table: string, statuses: string[]) => client.from(table).select("id", { count: "exact", head: true }).in("status", statuses);
  const [parseBacklog, submitBacklog, pollBacklog, finalizeBacklog, queueCleanup, importCleanup, activeRuns] = await Promise.all([
    count("bulk_import_files", ["uploaded", "parsing"]),
    count("bulk_import_queues", ["ready"]),
    count("bulk_openai_batches", ["validating", "in_progress", "finalizing", "cancelling", "completed"]),
    count("bulk_import_files", ["extracted", "finalizing"]),
    count("bulk_import_queues", ["deleting"]),
    count("bulk_imports", ["deleting"]),
    client.from("bulk_worker_runs").select("stage").eq("status", "running").gt("lease_expires_at", new Date().toISOString())
  ]);
  const firstError = parseBacklog.error || submitBacklog.error || pollBacklog.error || finalizeBacklog.error || queueCleanup.error || importCleanup.error || activeRuns.error;
  if (firstError) throw firstError;
  const backlog = {
    parse: Number(parseBacklog.count || 0),
    submit: Number(submitBacklog.count || 0),
    poll: Number(pollBacklog.count || 0),
    finalize: Number(finalizeBacklog.count || 0),
    cleanupQueue: Number(queueCleanup.count || 0),
    cleanupImport: Number(importCleanup.count || 0)
  };
  const remaining = Object.values(backlog).reduce((total, value) => total + value, 0);
  if (config.engineMode === "draining" && remaining === 0) {
    await client.from("bulk_pipeline_settings").update({ engine_mode: "off", engine_stopped_at: new Date().toISOString(), last_dispatched_at: new Date().toISOString() }).eq("id", 1).eq("engine_mode", "draining");
    return json({ engineMode: "off", drained: true, backlog, dispatched: 0, requested: 0, configVersion: config.version });
  }
  const activeByStage = (activeRuns.data || []).reduce<Record<string, number>>((counts, run) => ({ ...counts, [run.stage]: (counts[run.stage] || 0) + 1 }), {});
  const workerCount = (stage: string, backlogCount: number, limit: number, maximum: number) => Math.max(0, Math.min(maximum, Math.ceil(backlogCount / Math.max(1, limit))) - (activeByStage[stage] || 0));
  const stages = [
    ...Array(backlog.cleanupQueue > 0 ? 1 : 0).fill("cleanup_queue"),
    ...Array(backlog.cleanupImport > 0 ? 1 : 0).fill("cleanup_import"),
    ...Array(config.pollEnabled ? workerCount("poll", backlog.poll, config.pollClaimLimit, config.pollWorkers) : 0).fill("poll"),
    ...Array(config.submitEnabled ? workerCount("submit", backlog.submit, 1, config.submitWorkers) : 0).fill("submit"),
    ...Array(config.finalizeEnabled ? workerCount("finalize", backlog.finalize, config.finalizeClaimLimit, config.finalizeWorkers) : 0).fill("finalize"),
    ...Array(config.parseEnabled ? workerCount("parse", backlog.parse, config.parseClaimLimit, config.parseWorkers) : 0).fill("parse")
  ];
  await client.from("bulk_pipeline_settings").update({ last_dispatched_version: config.version, last_dispatched_at: new Date().toISOString() }).eq("id", 1);
  await client.from("bulk_worker_runs").update({ status: "failed", finished_at: new Date().toISOString(), error_message: "Worker lease expired before completion." }).eq("status", "running").lt("lease_expires_at", new Date().toISOString());
  await client.from("bulk_worker_runs").delete().neq("status", "running").lt("started_at", new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString());
  const workers = await Promise.allSettled(stages.map((stage) => fetch(`${origin}/api/internal/bulk-worker?stage=${stage}`, { method: "POST", headers: { authorization: `Bearer ${secret}` } })));
  return json({ engineMode: config.engineMode, backlog, activeByStage, dispatched: workers.filter((result) => result.status === "fulfilled").length, requested: stages.length, configVersion: config.version });
}
export default { fetch: GET };
