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
  const stages = [
    "cleanup_queue", "cleanup_import",
    ...Array(config.pollEnabled ? config.pollWorkers : 0).fill("poll"),
    ...Array(config.submitEnabled ? config.submitWorkers : 0).fill("submit"),
    ...Array(config.finalizeEnabled ? config.finalizeWorkers : 0).fill("finalize"),
    ...Array(config.parseEnabled ? config.parseWorkers : 0).fill("parse")
  ];
  await client.from("bulk_pipeline_settings").update({ last_dispatched_version: config.version, last_dispatched_at: new Date().toISOString() }).eq("id", 1);
  await client.from("bulk_worker_runs").update({ status: "failed", finished_at: new Date().toISOString(), error_message: "Worker lease expired before completion." }).eq("status", "running").lt("lease_expires_at", new Date().toISOString());
  await client.from("bulk_worker_runs").delete().neq("status", "running").lt("started_at", new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString());
  const workers = await Promise.allSettled(stages.map((stage) => fetch(`${origin}/api/internal/bulk-worker?stage=${stage}`, { method: "POST", headers: { authorization: `Bearer ${secret}` } })));
  return json({ dispatched: workers.filter((result) => result.status === "fulfilled").length, requested: stages.length, configVersion: config.version });
}
export default { fetch: GET };
