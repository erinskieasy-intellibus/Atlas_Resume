import { json, methodNotAllowed, unauthorized } from "../lib/http.js";
import { cleanupDeletedImport, cleanupDeletedQueue, finalizeExtractedFiles, parseBulkFiles, pollExtractionBatches, submitExtractionBatch } from "../lib/bulkWorker.js";

export async function POST(request: Request) {
  const secret = process.env.BULK_WORKER_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return unauthorized("Invalid worker credential.");
  const stage = new URL(request.url).searchParams.get("stage") || "parse";
  if (stage === "parse") return json(await parseBulkFiles(6));
  if (stage === "submit") return json(await submitExtractionBatch(500));
  if (stage === "poll") return json(await pollExtractionBatches(8));
  if (stage === "finalize") return json(await finalizeExtractedFiles(8));
  if (stage === "cleanup_queue") return json(await cleanupDeletedQueue());
  if (stage === "cleanup_import") return json(await cleanupDeletedImport());
  return json({ error: "Unknown worker stage." }, { status: 400 });
}
export default { fetch(request: Request) { return request.method === "POST" ? POST(request) : methodNotAllowed(["POST"]); } };
