import { randomUUID } from "node:crypto";
import { buildCandidateSearchDocument, normalizeCandidateProfile } from "../shared/candidate.js";
import { applyFieldConfigToProfile } from "../shared/fieldConfig.js";
import { getResumeFieldConfig } from "./lib/fieldConfigStore.js";
import { createCandidateEmbedding } from "./lib/openai.js";
import { createSupabaseAdmin } from "./lib/supabaseAdmin.js";
import { assertAllowedResume, safeResumeFileName } from "./lib/resumeText.js";
import { badRequest, json, methodNotAllowed, serverError } from "./lib/http.js";
import { requireCaptchaForAnonymousRequest } from "./lib/captcha.js";
import { getOpenJobPosting, UUID_PATTERN } from "./lib/jobPostings.js";
import { getCurrentUser } from "./lib/auth.js";

export async function POST(request: Request) {
  let uploadedPath = "";
  let phase = "request_form";

  try {
    const form = await request.formData();
    const file = form.get("resume");
    const profileValue = form.get("profile");
    const jobPostingValue = form.get("jobPostingId");
    const jobPostingId = typeof jobPostingValue === "string" ? jobPostingValue.trim() : "";

    if (!jobPostingId) {
      return badRequest("Select an open job posting before saving a resume.", undefined, "job_required");
    }

    if (!UUID_PATTERN.test(jobPostingId)) {
      return badRequest("Valid job posting id is required.", undefined, "job_validate");
    }

    phase = "job_lookup";
    const user = await getCurrentUser(request);
    const job = await getOpenJobPosting(jobPostingId, { includeInternal: user?.is_admin === true });
    if (!job) {
      return badRequest("This job posting is not open.", undefined, phase);
    }

    if (!(file instanceof File)) {
      return badRequest("Attach a resume file using the `resume` form field.", undefined, phase);
    }

    if (typeof profileValue !== "string") {
      return badRequest("Attach reviewed candidate JSON using the `profile` form field.", undefined, phase);
    }

    phase = "validate_file";
    assertAllowedResume(file);

    const captchaError = await requireCaptchaForAnonymousRequest(request, form);
    if (captchaError) return captchaError;

    phase = "field_config";
    const fieldConfig = await getResumeFieldConfig();

    phase = "validate_profile";
    const profile = applyFieldConfigToProfile(normalizeCandidateProfile(JSON.parse(profileValue)), fieldConfig);

    if (!profile.fullName) {
      return badRequest("Candidate name is required before saving.", undefined, phase);
    }

    const { client: supabase, bucket } = createSupabaseAdmin();
    const candidateId = randomUUID();
    const safeName = safeResumeFileName(file.name);
    uploadedPath = `${candidateId}/${safeName}`;
    const fileBuffer = Buffer.from(await file.arrayBuffer());

    phase = "supabase_upload";
    const upload = await supabase.storage.from(bucket).upload(uploadedPath, fileBuffer, {
      contentType: file.type || "application/octet-stream",
      upsert: false
    });

    if (upload.error) {
      throw new Error(upload.error.message);
    }

    const searchDocument = buildCandidateSearchDocument(profile);

    phase = "embedding";
    const embedding = await createCandidateEmbedding(profile);

    phase = "candidate_insert";
    const { data, error } = await supabase
      .from("candidates")
      .insert({
        id: candidateId,
        full_name: profile.fullName,
        email: profile.email || null,
        phone: profile.phone || null,
        headline: profile.headline || null,
        current_title: profile.currentTitle || null,
        seniority: profile.seniority,
        years_experience: profile.yearsExperience,
        location: profile.location || null,
        desired_roles: profile.desiredRoles,
        industries: profile.industries,
        skills: profile.skills,
        management_scope: profile.managementScope,
        education: profile.education,
        certifications: profile.certifications,
        links: profile.links,
        summary: profile.summary || null,
        extraction_notes: profile.extractionNotes,
        extracted_profile: profile,
        search_document: searchDocument,
        embedding,
        resume_bucket: bucket,
        resume_path: uploadedPath,
        resume_file_name: file.name,
        resume_mime_type: file.type || null,
        resume_size: file.size,
        job_posting_id: job.id
      })
      .select(
        "id, full_name, headline, current_title, seniority, years_experience, location, email, phone, desired_roles, industries, skills, management_scope, education, certifications, extracted_profile, resume_file_name, resume_path, job_posting_id, created_at"
      )
      .single();

    if (error) {
      await supabase.storage.from(bucket).remove([uploadedPath]);
      uploadedPath = "";
      throw new Error(error.message);
    }

    return json({ candidate: data });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return badRequest("Candidate profile JSON is malformed.", undefined, phase);
    }

    if (error instanceof Error && /Upload a|too large/.test(error.message)) {
      return badRequest(error.message, undefined, phase);
    }

    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "POST") return POST(request);
    return methodNotAllowed(["POST"]);
  }
};
