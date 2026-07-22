import { randomUUID } from "node:crypto";
import { authenticateBulkCliToken } from "../lib/bulkCliToken.js";
import { loadBulkPipelineSettings } from "../lib/bulkPipeline.js";
import { badRequest, json, methodNotAllowed, serverError, unauthorized } from "../lib/http.js";
import { UUID_PATTERN } from "../lib/jobPostings.js";
import { safeResumeFileName } from "../lib/resumeText.js";
import { createSupabaseAdmin } from "../lib/supabaseAdmin.js";

const queuePathForFile = (relativePath: string, originalName: string) => {
  const segments = relativePath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  return segments.length > 1 ? segments.slice(0, -1).join("/") : "Selected files";
};

export async function GET(request: Request) {
  if (!await authenticateBulkCliToken(request)) return unauthorized("Invalid, expired, or revoked CLI token.");
  const { client } = createSupabaseAdmin();
  const url = new URL(request.url);
  const importId = url.searchParams.get("importId");
  if (!importId) {
    const [{ data: imports, error }, { data: jobs, error: jobsError }, settings] = await Promise.all([
      client.from("bulk_imports").select("id, status, total_files, uploaded_files, completed_files, failed_files, created_at, job_postings(title)").order("created_at", { ascending: false }).limit(50),
      client.from("job_postings").select("id, title, status").neq("status", "archived").order("title"),
      loadBulkPipelineSettings(client)
    ]);
    if (error || jobsError) return serverError(error || jobsError, "cli_bulk_list");
    return json({ engineMode: settings.engineMode, imports: imports || [], jobs: jobs || [] });
  }
  if (!UUID_PATTERN.test(importId)) return badRequest("Invalid import id.");
  const [{ data: record, error }, { data: queues, error: queueError }] = await Promise.all([
    client.from("bulk_imports").select("id, status, total_files, uploaded_files, completed_files, failed_files, created_at, job_postings(title)").eq("id", importId).single(),
    client.from("bulk_import_queues").select("id, relative_path, status, total_files, uploaded_files, parsed_files, completed_files, failed_files").eq("import_id", importId).neq("status", "deleted").order("relative_path")
  ]);
  if (error || queueError) return serverError(error || queueError, "cli_bulk_status");
  return json({ import: record, queues: queues || [] });
}

export async function POST(request: Request) {
  const principal = await authenticateBulkCliToken(request);
  if (!principal) return unauthorized("Invalid, expired, or revoked CLI token.");
  try {
    const body = await request.json() as Record<string, unknown>;
    const { client, bucket } = createSupabaseAdmin();
    const settings = await loadBulkPipelineSettings(client);
    if (body.action === "create" && settings.engineMode !== "running") return json({ error: `Bulk engine is ${settings.engineMode}. Start it in Admin before creating an import.` }, { status: 409 });
    if (body.action === "sign" && settings.engineMode === "off") return json({ error: "Bulk engine is off. Start it before resuming uploads." }, { status: 409 });
    if (body.action === "create") {
      const jobPostingId = String(body.jobPostingId || "");
      if (!UUID_PATTERN.test(jobPostingId)) return badRequest("A valid job posting id is required.");
      if (!principal.createdBy) return unauthorized("The administrator who issued this token no longer exists. Create a new CLI token.");
      const { data, error } = await client.from("bulk_imports").insert({ created_by: principal.createdBy, job_posting_id: jobPostingId, status: "uploading" }).select("*").single();
      if (error) throw error;
      return json({ import: data }, { status: 201 });
    }
    if (body.action === "sign") {
      const importId = String(body.importId || "");
      const files = Array.isArray(body.files) ? body.files as Array<Record<string, unknown>> : [];
      if (!UUID_PATTERN.test(importId) || files.length < 1 || files.length > 100) return badRequest("Import id and 1–100 files are required.");
      const signed = [];
      const queueIds = new Map<string, string>();
      for (const file of files) {
        const name = String(file.name || "resume.pdf");
        const size = Number(file.size || 0);
        if (!name.toLowerCase().endsWith(".pdf") || size < 1 || size > 8 * 1024 * 1024) continue;
        const relativePath = String(file.relativePath || name);
        const queuePath = queuePathForFile(relativePath, name);
        let queueId = queueIds.get(queuePath);
        if (!queueId) {
          const existing = await client.from("bulk_import_queues").select("id").eq("import_id", importId).eq("relative_path", queuePath).maybeSingle();
          if (existing.error) throw existing.error;
          if (existing.data) queueId = existing.data.id;
          else {
            const created = await client.from("bulk_import_queues").insert({ import_id: importId, folder_name: queuePath.split("/").pop() || queuePath, relative_path: queuePath, status: "uploading" }).select("id").single();
            if (created.error) throw created.error;
            queueId = created.data.id;
          }
          queueIds.set(queuePath, queueId!);
        }
        const id = randomUUID();
        const path = `bulk/${importId}/${id}/${safeResumeFileName(name)}`;
        const inserted = await client.from("bulk_import_files").insert({ id, import_id: importId, queue_id: queueId, original_name: name, relative_path: relativePath, object_path: path, mime_type: "application/pdf", size_bytes: size });
        if (inserted.error) throw inserted.error;
        const upload = await client.storage.from(bucket).createSignedUploadUrl(path);
        if (upload.error) throw upload.error;
        signed.push({ id, relativePath, signedUrl: upload.data.signedUrl });
      }
      return json({ uploads: signed });
    }
    if (body.action === "uploaded") {
      const importId = String(body.importId || "");
      const ids = (Array.isArray(body.fileIds) ? body.fileIds : []).map(String).filter((id) => UUID_PATTERN.test(id));
      const touched = ids.length ? await client.from("bulk_import_files").select("queue_id").eq("import_id", importId).in("id", ids) : { data: [], error: null };
      if (touched.error) throw touched.error;
      if (ids.length) {
        const updated = await client.from("bulk_import_files").update({ status: "uploaded", phase: "queued" }).eq("import_id", importId).in("id", ids);
        if (updated.error) throw updated.error;
      }
      for (const queueId of new Set((touched.data || []).map((row) => row.queue_id))) await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queueId });
      return json({ ok: true });
    }
    if (body.action === "finish_upload") {
      const importId = String(body.importId || "");
      const queues = await client.from("bulk_import_queues").update({ upload_complete: true }).eq("import_id", importId).in("status", ["pending_upload", "uploading"]).select("id");
      if (queues.error) throw queues.error;
      await client.from("bulk_imports").update({ status: "queued" }).eq("id", importId).eq("status", "uploading");
      for (const queue of queues.data || []) await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      return json({ ok: true });
    }
    return badRequest("Unknown CLI action.");
  } catch (error) {
    return serverError(error, "cli_bulk_import");
  }
}

export default { fetch(request: Request) { return request.method === "GET" ? GET(request) : request.method === "POST" ? POST(request) : methodNotAllowed(["GET", "POST"]); } };
