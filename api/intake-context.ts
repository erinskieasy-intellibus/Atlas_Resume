import { getOpenJobPosting, UUID_PATTERN } from "./lib/jobPostings.js";
import { getCurrentUser } from "./lib/auth.js";
import { badRequest, json, methodNotAllowed, notFound, serverError } from "./lib/http.js";

export async function GET(request: Request) {
  let phase = "parse_request";

  try {
    const url = new URL(request.url);
    const jobId = url.searchParams.get("jobId")?.trim() ?? "";

    if (!UUID_PATTERN.test(jobId)) {
      return badRequest("Valid job posting id is required.", undefined, phase);
    }

    phase = "job_lookup";
    const user = await getCurrentUser(request);
    const job = await getOpenJobPosting(jobId, { includeInternal: user?.is_admin === true });
    if (!job) {
      return notFound("This application link is not open.", phase);
    }

    return json({ job });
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
