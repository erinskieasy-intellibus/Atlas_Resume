import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdmin } from "./supabaseAdmin.js";
import { getBulkWorkerConfig, getOpenAIConfig } from "./env.js";

export const BULK_WORKER_STAGES = ["parse", "submit", "poll", "finalize", "cleanup_queue", "cleanup_import"] as const;
export type BulkWorkerStage = typeof BULK_WORKER_STAGES[number];
export type BulkEngineMode = "off" | "running" | "draining";

export type BulkPipelineSettings = {
  id: number;
  version: number;
  engineMode: BulkEngineMode;
  engineStartedAt: string | null;
  engineStoppedAt: string | null;
  drainRequestedAt: string | null;
  uploadConcurrency: number;
  uploadQueueWindow: number;
  parseEnabled: boolean;
  parseWorkers: number;
  parseClaimLimit: number;
  parseQueueWindow: number;
  submitEnabled: boolean;
  submitWorkers: number;
  pollEnabled: boolean;
  pollWorkers: number;
  pollClaimLimit: number;
  finalizeEnabled: boolean;
  finalizeWorkers: number;
  finalizeClaimLimit: number;
  maxActiveBatches: number;
  maxBatchEnqueuedTokens: number;
  lastDispatchedVersion: number;
  lastDispatchedAt: string | null;
  updatedAt: string | null;
};

type SettingsRow = Record<string, unknown>;

const fallbackSettings = (): BulkPipelineSettings => {
  const workers = getBulkWorkerConfig();
  const openai = getOpenAIConfig();
  return {
    id: 1,
    version: 0,
    engineMode: "off",
    engineStartedAt: null,
    engineStoppedAt: null,
    drainRequestedAt: null,
    uploadConcurrency: 24,
    uploadQueueWindow: 8,
    parseEnabled: true,
    parseWorkers: workers.parseWorkers,
    parseClaimLimit: workers.parseClaimLimit,
    parseQueueWindow: workers.parseQueueWindow,
    submitEnabled: true,
    submitWorkers: workers.submitWorkers,
    pollEnabled: true,
    pollWorkers: workers.pollWorkers,
    pollClaimLimit: workers.pollClaimLimit,
    finalizeEnabled: true,
    finalizeWorkers: workers.finalizeWorkers,
    finalizeClaimLimit: workers.finalizeClaimLimit,
    maxActiveBatches: openai.maxActiveBatches,
    maxBatchEnqueuedTokens: openai.maxBatchEnqueuedTokens,
    lastDispatchedVersion: 0,
    lastDispatchedAt: null,
    updatedAt: null
  };
};

const numberValue = (value: unknown, fallback: number) => value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : fallback;
const booleanValue = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;

const mapSettings = (row: SettingsRow): BulkPipelineSettings => {
  const fallback = fallbackSettings();
  return {
    id: numberValue(row.id, 1),
    version: numberValue(row.version, fallback.version),
    engineMode: row.engine_mode === "running" || row.engine_mode === "draining" ? row.engine_mode : "off",
    engineStartedAt: typeof row.engine_started_at === "string" ? row.engine_started_at : null,
    engineStoppedAt: typeof row.engine_stopped_at === "string" ? row.engine_stopped_at : null,
    drainRequestedAt: typeof row.drain_requested_at === "string" ? row.drain_requested_at : null,
    uploadConcurrency: numberValue(row.upload_concurrency, fallback.uploadConcurrency),
    uploadQueueWindow: numberValue(row.upload_queue_window, fallback.uploadQueueWindow),
    parseEnabled: booleanValue(row.parse_enabled, fallback.parseEnabled),
    parseWorkers: numberValue(row.parse_workers, fallback.parseWorkers),
    parseClaimLimit: numberValue(row.parse_claim_limit, fallback.parseClaimLimit),
    parseQueueWindow: numberValue(row.parse_queue_window, fallback.parseQueueWindow),
    submitEnabled: booleanValue(row.submit_enabled, fallback.submitEnabled),
    submitWorkers: numberValue(row.submit_workers, fallback.submitWorkers),
    pollEnabled: booleanValue(row.poll_enabled, fallback.pollEnabled),
    pollWorkers: numberValue(row.poll_workers, fallback.pollWorkers),
    pollClaimLimit: numberValue(row.poll_claim_limit, fallback.pollClaimLimit),
    finalizeEnabled: booleanValue(row.finalize_enabled, fallback.finalizeEnabled),
    finalizeWorkers: numberValue(row.finalize_workers, fallback.finalizeWorkers),
    finalizeClaimLimit: numberValue(row.finalize_claim_limit, fallback.finalizeClaimLimit),
    maxActiveBatches: numberValue(row.max_active_batches, fallback.maxActiveBatches),
    maxBatchEnqueuedTokens: numberValue(row.max_batch_enqueued_tokens, fallback.maxBatchEnqueuedTokens),
    lastDispatchedVersion: numberValue(row.last_dispatched_version, fallback.lastDispatchedVersion),
    lastDispatchedAt: typeof row.last_dispatched_at === "string" ? row.last_dispatched_at : null,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null
  };
};

export async function loadBulkPipelineSettings(client?: SupabaseClient): Promise<BulkPipelineSettings> {
  const database = client ?? createSupabaseAdmin().client;
  const { data, error } = await database.from("bulk_pipeline_settings").select("*").eq("id", 1).maybeSingle();
  if (error) {
    if (/bulk_pipeline_settings.*(does not exist|schema cache)/i.test(error.message)) return fallbackSettings();
    throw error;
  }
  return data ? mapSettings(data as SettingsRow) : fallbackSettings();
}

export const stageIsEnabled = (stage: BulkWorkerStage, settings: BulkPipelineSettings) => {
  if (settings.engineMode === "off") return false;
  if (stage === "parse") return settings.parseEnabled && settings.parseWorkers > 0;
  if (stage === "submit") return settings.submitEnabled && settings.submitWorkers > 0;
  if (stage === "poll") return settings.pollEnabled && settings.pollWorkers > 0;
  if (stage === "finalize") return settings.finalizeEnabled && settings.finalizeWorkers > 0;
  return true;
};

export async function runTrackedBulkWorker<T extends Record<string, unknown>>(
  stage: BulkWorkerStage,
  configVersion: number,
  task: () => Promise<T>
): Promise<T> {
  const { client } = createSupabaseAdmin();
  const runId = randomUUID();
  const started = Date.now();
  const inserted = await client.from("bulk_worker_runs").insert({ id: runId, stage, config_version: configVersion });
  const trackingTableMissing = Boolean(inserted.error && /bulk_worker_runs.*(does not exist|schema cache)/i.test(inserted.error.message));
  if (inserted.error && !trackingTableMissing) throw inserted.error;
  try {
    const result = await task();
    if (!inserted.error) await client.from("bulk_worker_runs").update({
      status: "complete",
      result,
      finished_at: new Date().toISOString(),
      heartbeat_at: new Date().toISOString(),
      duration_ms: Date.now() - started
    }).eq("id", runId);
    return result;
  } catch (cause) {
    if (!inserted.error) await client.from("bulk_worker_runs").update({
      status: "failed",
      error_message: cause instanceof Error ? cause.message.slice(0, 1000) : "Worker failed",
      finished_at: new Date().toISOString(),
      heartbeat_at: new Date().toISOString(),
      duration_ms: Date.now() - started
    }).eq("id", runId);
    throw cause;
  }
}
