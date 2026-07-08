import { requireAuthenticatedUser } from "./lib/auth.js";
import { badRequest, json, methodNotAllowed, serverError } from "./lib/http.js";
import { createSupabaseAdmin } from "./lib/supabaseAdmin.js";

interface ResumeRecord {
  resume_bucket: string | null;
  resume_path: string | null;
  resume_file_name: string | null;
}

export async function GET(request: Request) {
  let phase = "parse_request";

  try {
    const user = await requireAuthenticatedUser(request);
    if (user instanceof Response) return user;

    const url = new URL(request.url);
    const candidateId = url.searchParams.get("candidateId")?.trim();
    const download = url.searchParams.get("download") === "true";

    if (!candidateId) {
      return badRequest("Candidate id is required.", undefined, phase);
    }

    const { client: supabase, bucket: defaultBucket } = createSupabaseAdmin();

    phase = "candidate_lookup";
    const { data, error } = await supabase
      .from("candidates")
      .select("resume_bucket, resume_path, resume_file_name")
      .eq("id", candidateId)
      .single();

    if (error) {
      throw new Error(error.message);
    }

    const record = data as ResumeRecord | null;
    if (!record?.resume_path) {
      return badRequest("No resume file is stored for this candidate.", undefined, phase);
    }

    phase = "signed_resume_url";
    const bucket = record.resume_bucket || defaultBucket;
    const options = download
      ? {
          download: record.resume_file_name || true
        }
      : undefined;
    const signed = await supabase.storage.from(bucket).createSignedUrl(record.resume_path, 300, options);

    if (signed.error) {
      throw new Error(signed.error.message);
    }

    return json({
      url: signed.data.signedUrl,
      fileName: record.resume_file_name,
      expiresIn: 300
    });
  } catch (error) {
    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    return methodNotAllowed(["GET"]);
  }
};
