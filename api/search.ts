import { createEmbedding } from "./lib/openai.js";
import { requireAuthenticatedUser } from "./lib/auth.js";
import { createSupabaseAdmin } from "./lib/supabaseAdmin.js";
import { badRequest, json, methodNotAllowed, serverError } from "./lib/http.js";
import { UUID_PATTERN } from "./lib/jobPostings.js";

interface SearchRequest {
  query?: string;
  matchCount?: number;
  threshold?: number;
  jobPostingId?: string | null;
}

export async function POST(request: Request) {
  let phase = "parse_request";

  try {
    const user = await requireAuthenticatedUser(request);
    if (user instanceof Response) return user;

    const body = (await request.json()) as SearchRequest;
    const query = typeof body.query === "string" ? body.query.trim() : "";

    if (query.length < 3) {
      return badRequest("Enter a more specific candidate search query.", undefined, "validate_query");
    }

    const matchCount = Math.min(Math.max(Number(body.matchCount) || 8, 1), 20);
    const threshold = Math.min(Math.max(Number(body.threshold) || 0.2, 0), 1);
    const jobPostingId = typeof body.jobPostingId === "string" ? body.jobPostingId.trim() : "";
    if (jobPostingId && !UUID_PATTERN.test(jobPostingId)) {
      return badRequest("Valid job posting id is required.", undefined, "validate_job_filter");
    }

    phase = "openai_embedding";
    const embedding = await createEmbedding(query);
    const { client: supabase } = createSupabaseAdmin();

    phase = "vector_search";
    const { data, error } = await supabase.rpc("match_candidates", {
      query_embedding: embedding,
      match_threshold: threshold,
      match_count: matchCount,
      filter_job_posting_id: jobPostingId || null
    });

    if (error) {
      throw new Error(error.message);
    }

    return json({ results: data ?? [] });
  } catch (error) {
    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "POST") return POST(request);
    return methodNotAllowed(["POST"]);
  }
};
