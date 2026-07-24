import { requireAdminUser } from "../lib/auth.js";
import { getMissingEnv, getSupabaseConfig } from "../lib/env.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";
import { createSupabaseAdmin } from "../lib/supabaseAdmin.js";

const VIEWS = new Set(["resume-files", "vector-store", "api-health"]);

export async function GET(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;

  const url = new URL(request.url);
  const view = url.searchParams.get("view") || "resume-files";
  if (!VIEWS.has(view)) return badRequest("Unknown system view.");

  const { client, bucket } = createSupabaseAdmin();

  try {
    if (view === "resume-files") {
      const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
      const pageSize = 25;
      const from = (page - 1) * pageSize;
      const response = await client
        .from("candidates")
        .select("id, full_name, resume_file_name, resume_path, resume_mime_type, resume_size, created_at, job_postings(title)", { count: "exact" })
        .not("resume_path", "is", null)
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);
      if (response.error) throw response.error;
      return json({ view, files: response.data || [], page, pageSize, total: response.count || 0, generatedAt: new Date().toISOString() });
    }

    if (view === "vector-store") {
      const [candidates, embedded, pending, failed] = await Promise.all([
        client.from("candidates").select("id", { count: "exact", head: true }),
        client.from("candidates").select("id", { count: "exact", head: true }).not("embedding", "is", null),
        client.from("bulk_import_files").select("id", { count: "exact", head: true }).in("status", ["extracted", "finalizing"]),
        client.from("bulk_import_files").select("id", { count: "exact", head: true }).eq("status", "failed").eq("failure_stage", "finalize")
      ]);
      const error = candidates.error || embedded.error || pending.error || failed.error;
      if (error) throw error;
      const total = candidates.count || 0;
      const embeddedCount = embedded.count || 0;
      return json({
        view,
        vectors: {
          candidates: total,
          embedded: embeddedCount,
          missing: Math.max(0, total - embeddedCount),
          pending: pending.count || 0,
          failed: failed.count || 0,
          model: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
          dimensions: 1536
        },
        generatedAt: new Date().toISOString()
      });
    }

    const startedAt = Date.now();
    const [database, storage] = await Promise.all([
      client.from("candidates").select("id", { count: "exact", head: true }),
      client.storage.from(bucket).list("", { limit: 1 })
    ]);
    const missing = getMissingEnv();
    const supabase = getSupabaseConfig();
    return json({
      view,
      health: {
        ok: !database.error && !storage.error && missing.length === 0,
        runtime: "vercel-serverless",
        latencyMs: Date.now() - startedAt,
        checks: [
          { name: "Environment", ok: missing.length === 0, detail: missing.length ? `${missing.length} required variables missing` : "Required production variables configured" },
          { name: "Database", ok: !database.error, detail: database.error?.message || `${database.count || 0} candidate records reachable` },
          { name: "Resume storage", ok: !storage.error, detail: storage.error?.message || `Bucket ${supabase.resumeBucket} reachable` },
          { name: "OpenAI", ok: Boolean(process.env.OPENAI_API_KEY), detail: `Embedding model ${process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small"} configured` }
        ]
      },
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    return serverError(error, `admin_system_${view}`);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    return methodNotAllowed(["GET"]);
  }
};
