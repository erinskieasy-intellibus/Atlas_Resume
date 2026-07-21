import { json, methodNotAllowed, unauthorized } from "../lib/http.js";
import { cleanupDeletedImport, cleanupDeletedQueue, finalizeExtractedFiles, parseBulkFiles, pollExtractionBatches, submitExtractionBatch } from "../lib/bulkWorker.js";
import { BULK_WORKER_STAGES, loadBulkPipelineSettings, runTrackedBulkWorker, stageIsEnabled, type BulkWorkerStage } from "../lib/bulkPipeline.js";

export async function POST(request: Request) {
  const secret = process.env.BULK_WORKER_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return unauthorized("Invalid worker credential.");
  const requestedStage = new URL(request.url).searchParams.get("stage") || "parse";
  if (!BULK_WORKER_STAGES.includes(requestedStage as BulkWorkerStage)) return json({ error: "Unknown worker stage." }, { status: 400 });
  const stage = requestedStage as BulkWorkerStage;
  const config = await loadBulkPipelineSettings();
  if (!stageIsEnabled(stage, config)) return json({ skipped: true, stage, configVersion: config.version });
  return json(await runTrackedBulkWorker(stage, config.version, async () => {
    if (stage === "parse") return parseBulkFiles(config.parseClaimLimit, config.parseQueueWindow);
    if (stage === "submit") return submitExtractionBatch(500, config);
    if (stage === "poll") return pollExtractionBatches(config.pollClaimLimit);
    if (stage === "finalize") return finalizeExtractedFiles(config.finalizeClaimLimit);
    if (stage === "cleanup_queue") return cleanupDeletedQueue();
    return cleanupDeletedImport();
  }));
}
export default { fetch(request: Request) { return request.method === "POST" ? POST(request) : methodNotAllowed(["POST"]); } };
