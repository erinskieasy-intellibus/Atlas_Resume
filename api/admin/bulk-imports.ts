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
  const { data, error } = await client.from("bulk_imports").select("*, job_postings(title)").order("created_at", { ascending: false }).limit(25);
  if (error) return serverError(error, "bulk_import_list");
  return json({ imports: data ?? [] });
}

export async function POST(request: Request) {
  let phase = "request";
  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;
    const body = await request.json() as { action?: string; jobPostingId?: string; importId?: string; files?: Array<{ name?: string; type?: string; size?: number }> };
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
        const { error: rowError } = await client.from("bulk_import_files").insert({ id, import_id: body.importId, original_name: name, object_path: path, mime_type: file.type || "application/pdf", size_bytes: size });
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

    return badRequest("Unknown bulk import action.");
  } catch (error) {
    return serverError(error, phase);
  }
}

export default { fetch(request: Request) { if (request.method === "GET") return GET(request); if (request.method === "POST") return POST(request); return methodNotAllowed(["GET", "POST"]); } };
