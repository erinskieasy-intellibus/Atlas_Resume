import {
  createIntakeVerificationCookie,
  getIntakeVerificationMaxAge,
  hasIntakeVerification,
  verifyTurnstileToken
} from "./lib/captcha.js";
import { badRequest, json, methodNotAllowed, serverError } from "./lib/http.js";
import { getOpenJobPosting, UUID_PATTERN } from "./lib/jobPostings.js";
import { getCurrentUser } from "./lib/auth.js";

interface VerificationRequestBody {
  jobPostingId?: unknown;
  turnstileToken?: unknown;
}

export async function GET(request: Request) {
  const jobId = new URL(request.url).searchParams.get("jobId")?.trim() ?? "";
  if (!UUID_PATTERN.test(jobId)) {
    return badRequest("Valid job posting id is required.", undefined, "job_validate");
  }

  return json({ verified: hasIntakeVerification(request, jobId) });
}

export async function POST(request: Request) {
  let phase = "request_json";

  try {
    const body = (await request.json()) as VerificationRequestBody;
    const jobId = typeof body.jobPostingId === "string" ? body.jobPostingId.trim() : "";
    const token = typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";

    if (!UUID_PATTERN.test(jobId)) {
      return badRequest("Valid job posting id is required.", undefined, "job_validate");
    }
    if (!token) {
      return badRequest("Complete the verification challenge before continuing.", undefined, "captcha_required");
    }

    phase = "job_lookup";
    const user = await getCurrentUser(request);
    const job = await getOpenJobPosting(jobId, { includeInternal: user?.is_admin === true });
    if (!job) {
      return badRequest("This application link is not open.", undefined, phase);
    }

    phase = "captcha_verify";
    const result = await verifyTurnstileToken(request, token);
    if (!result.success) {
      return badRequest(
        "Verification failed. Refresh the challenge and try again.",
        { codes: result["error-codes"] ?? [] },
        phase
      );
    }

    const response = json({ verified: true, expiresIn: getIntakeVerificationMaxAge() });
    response.headers.append("Set-Cookie", createIntakeVerificationCookie(request, jobId));
    return response;
  } catch (error) {
    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    if (request.method === "POST") return POST(request);
    return methodNotAllowed(["GET", "POST"]);
  }
};
