import { randomUUID } from "node:crypto";
import { requireAdminUser } from "../lib/auth.js";
import { createSupabaseAdmin } from "../lib/supabaseAdmin.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";
import { UUID_PATTERN } from "../lib/jobPostings.js";
import { safeResumeFileName } from "../lib/resumeText.js";
import { cancelQueueOpenAIBatches } from "../lib/bulkWorker.js";

const queuePathForFile = (relativePath: string, originalName: string) => {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length <= 1) return "Selected files";
  return segments.slice(0, -1).join("/") || originalName;
};

export async function GET(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;
  const { client } = createSupabaseAdmin();
  const url = new URL(request.url);
  const importId = url.searchParams.get("importId");
  if (importId && UUID_PATTERN.test(importId)) {
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const pageSize = Math.min(100, Math.max(10, Number(url.searchParams.get("pageSize") || 50)));
    const status = url.searchParams.get("status");
    const queueId = url.searchParams.get("queueId");
    let query = client.from("bulk_import_files")
      .select("id, queue_id, original_name, relative_path, size_bytes, status, phase, failure_stage, error_message, openai_batch_local_id, candidate_id, pause_requested, attempt_count, updated_at", { count: "exact" })
      .eq("import_id", importId).order("created_at").range((page - 1) * pageSize, page * pageSize - 1);
    if (status) query = query.eq("status", status);
    if (queueId && UUID_PATTERN.test(queueId)) query = query.eq("queue_id", queueId);
    const [{ data: files, error, count }, { data: batches, error: batchError }, { data: queues, error: queueError }] = await Promise.all([
      query,
      (queueId && UUID_PATTERN.test(queueId)
        ? client.from("bulk_openai_batches").select("id, queue_id, attempt, openai_batch_id, status, request_count, request_completed, request_failed, submitted_at, completed_at").eq("queue_id", queueId)
        : client.from("bulk_openai_batches").select("id, queue_id, attempt, openai_batch_id, status, request_count, request_completed, request_failed, submitted_at, completed_at").eq("import_id", importId)).order("created_at"),
      client.from("bulk_import_queues").select("*").eq("import_id", importId).neq("status", "deleted").order("relative_path")
    ]);
    if (error || batchError || queueError) return serverError(error || batchError || queueError, "bulk_import_detail");
    return json({ files: files ?? [], batches: batches ?? [], queues: queues ?? [], page, pageSize, total: count ?? 0 });
  }
  const { data, error } = await client.from("bulk_imports").select("*, job_postings(title)").order("created_at", { ascending: false }).limit(25);
  if (error) return serverError(error, "bulk_import_list");
  return json({ imports: data ?? [] });
}

export async function POST(request: Request) {
  let phase = "request";
  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;
    const body = await request.json() as { action?: string; jobPostingId?: string; importId?: string; queueId?: string; fileId?: string; files?: Array<{ name?: string; type?: string; size?: number; relativePath?: string }> };
    const { client, bucket } = createSupabaseAdmin();

    if (body.action === "create") {
      if (!body.jobPostingId || !UUID_PATTERN.test(body.jobPostingId)) return badRequest("A valid job posting is required.");
      const { data, error } = await client.from("bulk_imports").insert({ created_by: user.id, job_posting_id: body.jobPostingId }).select("*").single();
      if (error) throw error;
      return json({ import: data }, { status: 201 });
    }

    if (body.action === "sign") {
      if (!body.importId || !UUID_PATTERN.test(body.importId) || !Array.isArray(body.files) || body.files.length < 1 || body.files.length > 100) return badRequest("Import id and 1–100 files are required.");
      const signed = [];
      const queueIds = new Map<string, string>();
      for (const file of body.files) {
        const name = String(file.name || "resume.pdf");
        const size = Number(file.size || 0);
        if (size < 1 || size > 8 * 1024 * 1024 || !name.toLowerCase().endsWith(".pdf")) continue;
        const relativePath = String(file.relativePath || name);
        const queuePath = queuePathForFile(relativePath, name);
        let queueId = queueIds.get(queuePath);
        if (!queueId) {
          const { data: existingQueue } = await client.from("bulk_import_queues").select("id").eq("import_id", body.importId).eq("relative_path", queuePath).maybeSingle();
          if (existingQueue) queueId = existingQueue.id;
          else {
            const { data: createdQueue, error: queueError } = await client.from("bulk_import_queues").insert({ import_id: body.importId, folder_name: queuePath.split("/").pop() || queuePath, relative_path: queuePath, status: "uploading" }).select("id").single();
            if (queueError) throw queueError;
            queueId = createdQueue.id;
          }
          queueIds.set(queuePath, queueId!);
        }
        const id = randomUUID();
        const path = `bulk/${body.importId}/${id}/${safeResumeFileName(name)}`;
        const { error: rowError } = await client.from("bulk_import_files").insert({ id, import_id: body.importId, queue_id: queueId!, original_name: name, relative_path: relativePath, object_path: path, mime_type: file.type || "application/pdf", size_bytes: size });
        if (rowError) throw rowError;
        const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(path);
        if (error) throw error;
        signed.push({ id, path, signedUrl: data.signedUrl });
      }
      await client.rpc("refresh_bulk_import_counts", { target_import_id: body.importId });
      for (const queueId of queueIds.values()) await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queueId });
      return json({ uploads: signed });
    }

    if (body.action === "uploaded") {
      if (!body.importId || !Array.isArray(body.files)) return badRequest("Import id and uploaded file ids are required.");
      const ids = body.files.map((value) => String(value)).filter((value) => UUID_PATTERN.test(value));
      const { data: touchedFiles } = ids.length ? await client.from("bulk_import_files").select("queue_id").eq("import_id", body.importId).in("id", ids) : { data: [] };
      if (ids.length) await client.from("bulk_import_files").update({ status: "uploaded", phase: "queued", error_message: null }).eq("import_id", body.importId).in("id", ids);
      await client.from("bulk_imports").update({ status: "queued" }).eq("id", body.importId).eq("status", "uploading");
      await client.rpc("refresh_bulk_import_counts", { target_import_id: body.importId });
      for (const queueId of new Set((touchedFiles ?? []).map((file) => file.queue_id))) await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queueId });
      return json({ ok: true });
    }

    if (body.action === "finish_upload") {
      if (!body.importId || !UUID_PATTERN.test(body.importId)) return badRequest("Valid import id is required.");
      const { data: queues, error } = await client.from("bulk_import_queues").update({ upload_complete: true }).eq("import_id", body.importId).in("status", ["pending_upload", "uploading"]).select("id");
      if (error) throw error;
      for (const queue of queues ?? []) await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      return json({ ok: true });
    }

    if (body.action === "pause_import" || body.action === "resume_import") {
      if (!body.importId || !UUID_PATTERN.test(body.importId)) return badRequest("Valid import id is required.");
      if (body.action === "pause_import") {
        const { error } = await client.from("bulk_imports").update({ status: "paused" }).eq("id", body.importId).not("status", "in", "(deleting,deleted,complete)");
        if (error) throw error;
        const { data: pausedQueues } = await client.from("bulk_import_queues").update({ status: "paused", pause_requested: true }).eq("import_id", body.importId).not("status", "in", "(deleting,deleted,complete)").select("id");
        for (const queue of pausedQueues ?? []) await cancelQueueOpenAIBatches(queue.id);
      } else {
        const { error } = await client.from("bulk_imports").update({ status: "processing" }).eq("id", body.importId).eq("status", "paused");
        if (error) throw error;
        const { data: pausedFiles } = await client.from("bulk_import_files").select("id, paused_from_status").eq("import_id", body.importId).eq("status", "paused");
        for (const resumeStatus of ["uploaded", "parsed", "extracted"]) {
          const ids = (pausedFiles ?? []).filter((file) => (file.paused_from_status || "uploaded") === resumeStatus).map((file) => file.id);
          if (ids.length) await client.from("bulk_import_files").update({ status: resumeStatus, paused_from_status: null, pause_requested: false, phase: "resumed" }).in("id", ids);
        }
        const { data: resumedQueues } = await client.from("bulk_import_queues").update({ status: "queued", pause_requested: false }).eq("import_id", body.importId).eq("status", "paused").select("id");
        for (const queue of resumedQueues ?? []) await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      }
      return json({ ok: true });
    }

    if (body.action === "delete_import") {
      if (!body.importId || !UUID_PATTERN.test(body.importId)) return badRequest("Valid import id is required.");
      const { error } = await client.from("bulk_imports").update({ status: "deleting", deleted_by: user.id, deletion_error: null }).eq("id", body.importId).not("status", "eq", "deleted");
      if (error) throw error;
      return json({ ok: true, message: "Deletion has been queued." }, { status: 202 });
    }

    if (["pause_queue", "resume_queue", "retry_queue", "delete_queue"].includes(body.action || "")) {
      if (!body.importId || !body.queueId || !UUID_PATTERN.test(body.importId) || !UUID_PATTERN.test(body.queueId)) return badRequest("Valid import and queue ids are required.");
      const { data: queue, error: queueLookupError } = await client.from("bulk_import_queues").select("*").eq("id", body.queueId).eq("import_id", body.importId).single();
      if (queueLookupError || !queue) return badRequest("Import queue was not found.");

      if (body.action === "pause_queue") {
        await client.from("bulk_import_queues").update({ status: "paused", pause_requested: true }).eq("id", queue.id).not("status", "in", "(deleting,deleted,complete)");
        await client.from("bulk_import_files").update({ status: "paused", paused_from_status: "uploaded", phase: "paused" }).eq("queue_id", queue.id).eq("status", "uploaded");
        await client.from("bulk_import_files").update({ status: "paused", paused_from_status: "parsed", phase: "paused" }).eq("queue_id", queue.id).eq("status", "parsed");
        await client.from("bulk_import_files").update({ status: "paused", paused_from_status: "extracted", phase: "paused" }).eq("queue_id", queue.id).eq("status", "extracted");
        await client.from("bulk_import_files").update({ pause_requested: true, phase: "pause_requested" }).eq("queue_id", queue.id).in("status", ["parsing", "finalizing"]);
        await cancelQueueOpenAIBatches(queue.id);
      } else if (body.action === "resume_queue") {
        const { data: pausedFiles, error: pausedError } = await client.from("bulk_import_files").select("id, paused_from_status").eq("queue_id", queue.id).eq("status", "paused");
        if (pausedError) throw pausedError;
        for (const resumeStatus of ["uploaded", "parsed", "extracted"]) {
          const ids = (pausedFiles ?? []).filter((file) => (file.paused_from_status || "uploaded") === resumeStatus).map((file) => file.id);
          if (ids.length) await client.from("bulk_import_files").update({ status: resumeStatus, paused_from_status: null, pause_requested: false, phase: "resumed" }).in("id", ids);
        }
        await client.from("bulk_import_files").update({ pause_requested: false }).eq("queue_id", queue.id);
        await client.from("bulk_import_queues").update({ status: "queued", pause_requested: false, last_error: null }).eq("id", queue.id).eq("status", "paused");
        await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      } else if (body.action === "retry_queue") {
        const { data: failedFiles, error: failedError } = await client.from("bulk_import_files").select("id, failure_stage").eq("queue_id", queue.id).eq("status", "failed");
        if (failedError) throw failedError;
        const retryStatuses: Record<string, string> = { upload: "pending_upload", parse: "uploaded", openai: "parsed", finalize: "extracted" };
        for (const [failureStage, retryStatus] of Object.entries(retryStatuses)) {
          const ids = (failedFiles ?? []).filter((file) => (file.failure_stage || "parse") === failureStage).map((file) => file.id);
          if (ids.length) await client.from("bulk_import_files").update({ status: retryStatus, phase: "retry_queued", error_message: null, next_retry_at: null, attempt_count: 0 }).in("id", ids);
        }
        await client.from("bulk_import_queues").update({ status: queue.status === "paused" || queue.pause_requested ? "paused" : "queued", retry_count: Number(queue.retry_count || 0) + 1, last_error: null }).eq("id", queue.id);
        await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      } else {
        await client.from("bulk_import_queues").update({ status: "deleting", delete_requested: true, pause_requested: true, last_error: null }).eq("id", queue.id).not("status", "eq", "deleted");
        await cancelQueueOpenAIBatches(queue.id);
      }
      return json({ ok: true, message: body.action === "delete_queue" ? "Queue deletion has been queued." : "Queue updated." }, { status: body.action === "delete_queue" ? 202 : 200 });
    }

    if (body.action === "pause_file" || body.action === "resume_file" || body.action === "delete_file") {
      if (!body.importId || !body.fileId || !UUID_PATTERN.test(body.importId) || !UUID_PATTERN.test(body.fileId)) return badRequest("Valid import and file ids are required.");
      const { data: file, error: lookupError } = await client.from("bulk_import_files").select("*").eq("id", body.fileId).eq("import_id", body.importId).single();
      if (lookupError || !file) return badRequest("Import document was not found.");
      if (body.action === "pause_file") {
        if (file.status === "batch_submitted") return badRequest("This document is inside an active OpenAI batch. Pause the import or wait for the batch result.");
        if (["parsing", "finalizing"].includes(file.status)) {
          await client.from("bulk_import_files").update({ pause_requested: true, phase: "pause_requested" }).eq("id", file.id);
        } else if (!["complete", "failed", "cancelled", "paused"].includes(file.status)) {
          await client.from("bulk_import_files").update({ status: "paused", paused_from_status: file.status, pause_requested: false, phase: "paused" }).eq("id", file.id);
        }
      } else if (body.action === "resume_file") {
        if (file.pause_requested) {
          await client.from("bulk_import_files").update({ pause_requested: false, phase: file.status }).eq("id", file.id);
        } else {
          const resumeStatus = file.paused_from_status || "uploaded";
          await client.from("bulk_import_files").update({ status: resumeStatus, paused_from_status: null, pause_requested: false, phase: "resumed" }).eq("id", file.id).eq("status", "paused");
        }
      } else {
        if (file.status === "batch_submitted") return badRequest("Cancel or pause the import before deleting a document in an active OpenAI batch.");
        if (file.candidate_id) await client.from("candidates").delete().eq("id", file.candidate_id);
        const paths = [file.object_path, file.text_path].filter(Boolean);
        if (paths.length) {
          const removal = await client.storage.from(bucket).remove(paths);
          if (removal.error) throw removal.error;
        }
        await client.from("bulk_import_files").delete().eq("id", file.id);
        await client.rpc("refresh_bulk_import_counts", { target_import_id: body.importId });
      }
      await client.rpc("refresh_bulk_queue_counts", { target_queue_id: file.queue_id });
      return json({ ok: true });
    }

    return badRequest("Unknown bulk import action.");
  } catch (error) {
    return serverError(error, phase);
  }
}

export default { fetch(request: Request) { if (request.method === "GET") return GET(request); if (request.method === "POST") return POST(request); return methodNotAllowed(["GET", "POST"]); } };
