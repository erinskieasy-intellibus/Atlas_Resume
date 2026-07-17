import { randomUUID } from "node:crypto";
import { requireAdminUser } from "../lib/auth.js";
import { createSupabaseAdmin } from "../lib/supabaseAdmin.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";
import { UUID_PATTERN } from "../lib/jobPostings.js";
import { safeResumeFileName } from "../lib/resumeText.js";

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
    let query = client.from("bulk_import_files")
      .select("id, original_name, relative_path, size_bytes, status, phase, error_message, openai_batch_local_id, candidate_id, pause_requested, updated_at", { count: "exact" })
      .eq("import_id", importId).order("created_at").range((page - 1) * pageSize, page * pageSize - 1);
    if (status) query = query.eq("status", status);
    const [{ data: files, error, count }, { data: batches, error: batchError }] = await Promise.all([
      query,
      client.from("bulk_openai_batches").select("id, openai_batch_id, status, request_count, request_completed, request_failed, submitted_at, completed_at").eq("import_id", importId).order("created_at")
    ]);
    if (error || batchError) return serverError(error || batchError, "bulk_import_detail");
    return json({ files: files ?? [], batches: batches ?? [], page, pageSize, total: count ?? 0 });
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
    const body = await request.json() as { action?: string; jobPostingId?: string; importId?: string; fileId?: string; files?: Array<{ name?: string; type?: string; size?: number; relativePath?: string }> };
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
      for (const file of body.files) {
        const name = String(file.name || "resume.pdf");
        const size = Number(file.size || 0);
        if (size < 1 || size > 8 * 1024 * 1024 || !name.toLowerCase().endsWith(".pdf")) continue;
        const id = randomUUID();
        const path = `bulk/${body.importId}/${id}/${safeResumeFileName(name)}`;
        const { error: rowError } = await client.from("bulk_import_files").insert({ id, import_id: body.importId, original_name: name, relative_path: file.relativePath || name, object_path: path, mime_type: file.type || "application/pdf", size_bytes: size });
        if (rowError) throw rowError;
        const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(path);
        if (error) throw error;
        signed.push({ id, path, signedUrl: data.signedUrl });
      }
      await client.rpc("refresh_bulk_import_counts", { target_import_id: body.importId });
      return json({ uploads: signed });
    }

    if (body.action === "uploaded") {
      if (!body.importId || !Array.isArray(body.files)) return badRequest("Import id and uploaded file ids are required.");
      const ids = body.files.map((value) => String(value)).filter((value) => UUID_PATTERN.test(value));
      if (ids.length) await client.from("bulk_import_files").update({ status: "uploaded", phase: "queued", error_message: null }).eq("import_id", body.importId).in("id", ids);
      await client.from("bulk_imports").update({ status: "queued" }).eq("id", body.importId).eq("status", "uploading");
      await client.rpc("refresh_bulk_import_counts", { target_import_id: body.importId });
      return json({ ok: true });
    }

    if (body.action === "pause_import" || body.action === "resume_import") {
      if (!body.importId || !UUID_PATTERN.test(body.importId)) return badRequest("Valid import id is required.");
      if (body.action === "pause_import") {
        const { error } = await client.from("bulk_imports").update({ status: "paused" }).eq("id", body.importId).not("status", "in", "(deleting,deleted,complete)");
        if (error) throw error;
      } else {
        const { error } = await client.from("bulk_imports").update({ status: "processing" }).eq("id", body.importId).eq("status", "paused");
        if (error) throw error;
      }
      return json({ ok: true });
    }

    if (body.action === "delete_import") {
      if (!body.importId || !UUID_PATTERN.test(body.importId)) return badRequest("Valid import id is required.");
      const { error } = await client.from("bulk_imports").update({ status: "deleting", deleted_by: user.id, deletion_error: null }).eq("id", body.importId).not("status", "eq", "deleted");
      if (error) throw error;
      return json({ ok: true, message: "Deletion has been queued." }, { status: 202 });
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
      return json({ ok: true });
    }

    return badRequest("Unknown bulk import action.");
  } catch (error) {
    return serverError(error, phase);
  }
}

export default { fetch(request: Request) { if (request.method === "GET") return GET(request); if (request.method === "POST") return POST(request); return methodNotAllowed(["GET", "POST"]); } };
