import { requireAdminUser, requireAuthenticatedUser } from "./lib/auth.js";
import {
  createJobPosting,
  listJobPostings,
  normalizeJobPayload,
  updateJobPosting,
  UUID_PATTERN
} from "./lib/jobPostings.js";
import { badRequest, json, methodNotAllowed, notFound, serverError } from "./lib/http.js";

interface SaveJobPostingRequest {
  id?: unknown;
  title?: unknown;
  shortDescription?: unknown;
  externalPostUrl?: unknown;
  workArrangement?: unknown;
  employmentType?: unknown;
  isInternal?: unknown;
  status?: unknown;
}

export async function GET(request: Request) {
  const phase = "job_postings_fetch";

  try {
    const user = await requireAuthenticatedUser(request);
    if (user instanceof Response) return user;

    return json({
      jobs: await listJobPostings({
        onlyOpen: !user.is_admin,
        includeInternal: user.is_admin
      })
    });
  } catch (error) {
    return serverError(error, phase);
  }
}

export async function POST(request: Request) {
  let phase = "parse_request";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    const body = (await request.json()) as SaveJobPostingRequest;
    const input = normalizeJobPayload(body);

    if (!input.title) {
      return badRequest("Job title is required.", undefined, "job_validate");
    }

    phase = "job_create";
    return json({
      job: await createJobPosting(input)
    });
  } catch (error) {
    if (error instanceof TypeError) {
      return badRequest(error.message, undefined, "job_validate");
    }
    return serverError(error, phase);
  }
}

export async function PUT(request: Request) {
  let phase = "parse_request";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    const body = (await request.json()) as SaveJobPostingRequest;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!UUID_PATTERN.test(id)) {
      return badRequest("Valid job posting id is required.", undefined, "job_validate");
    }

    const input = normalizeJobPayload(body);
    if (!input.title) {
      return badRequest("Job title is required.", undefined, "job_validate");
    }

    phase = "job_update";
    const job = await updateJobPosting(id, input);
    if (!job) {
      return notFound("Job posting was not found.", phase);
    }

    return json({ job });
  } catch (error) {
    if (error instanceof TypeError) {
      return badRequest(error.message, undefined, "job_validate");
    }
    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    if (request.method === "POST") return POST(request);
    if (request.method === "PUT") return PUT(request);
    return methodNotAllowed(["GET", "POST", "PUT"]);
  }
};
