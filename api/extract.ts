import { extractCandidateProfile } from "./lib/openai.js";
import { assertAllowedResume, extractResumeText } from "./lib/resumeText.js";
import { badRequest, json, methodNotAllowed, serverError } from "./lib/http.js";
import { getResumeFieldConfig } from "./lib/fieldConfigStore.js";
import { requireCaptchaForAnonymousRequest } from "./lib/captcha.js";
import { getOpenJobPosting, UUID_PATTERN } from "./lib/jobPostings.js";
import { getCurrentUser } from "./lib/auth.js";

export async function POST(request: Request) {
  let phase = "request_form";

  try {
    const form = await request.formData();
    const file = form.get("resume");
    const jobPostingValue = form.get("jobPostingId");
    const jobPostingId = typeof jobPostingValue === "string" ? jobPostingValue.trim() : "";

    if (!jobPostingId) {
      return badRequest("Select an open job posting before processing a resume.", undefined, "job_required");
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

    phase = "validate_file";
    assertAllowedResume(file);

    const captchaError = await requireCaptchaForAnonymousRequest(request, form);
    if (captchaError) return captchaError;

    phase = "resume_parse";
    const text = await extractResumeText(file);
    if (text.length < 120) {
      return badRequest("The resume text was too short to extract reliably. Scanned PDFs need OCR first.", undefined, phase);
    }

    phase = "field_config";
    const fieldConfig = await getResumeFieldConfig();

    phase = "openai_extract";
    const profile = await extractCandidateProfile(text, file.name, fieldConfig);

    return json({
      profile,
      fieldConfig,
      job,
      file: {
        name: file.name,
        type: file.type,
        size: file.size
      },
      extractedAt: new Date().toISOString()
    });
  } catch (error) {
    if (error instanceof Error && /Upload a|too large|too short/.test(error.message)) {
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
