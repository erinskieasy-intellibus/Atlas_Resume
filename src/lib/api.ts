import type { CandidateProfile, StoredCandidate } from "../../shared/candidate";
import type { ResumeFieldConfig } from "../../shared/fieldConfig";

export interface ExtractResponse {
  profile: CandidateProfile;
  fieldConfig?: ResumeFieldConfig[];
  file: {
    name: string;
    type: string;
    size: number;
  };
  extractedAt: string;
}

export interface SaveResponse {
  candidate: StoredCandidate;
}

export interface SearchResponse {
  results: StoredCandidate[];
}

export interface FieldConfigResponse {
  fields: ResumeFieldConfig[];
}

export interface ResumeUrlResponse {
  url: string;
  fileName: string | null;
  expiresIn: number;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
}

export interface AuthResponse {
  user: AuthUser | null;
}

export interface LogoutResponse {
  ok: boolean;
}

interface ErrorResponseBody {
  error?: unknown;
  details?: unknown;
  phase?: unknown;
  status?: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export class ApiError extends Error {
  endpoint: string;
  status: number;
  phase?: string;
  details?: unknown;

  constructor(message: string, endpoint: string, status: number, phase?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.endpoint = endpoint;
    this.status = status;
    this.phase = phase;
    this.details = details;
  }
}

const readJson = async <T>(response: Response): Promise<T> => {
  const endpoint = response.url || "unknown endpoint";
  const contentType = response.headers.get("content-type") ?? "";
  const rawBody = await response.text();
  let data: unknown = {};

  if (rawBody) {
    try {
      data = JSON.parse(rawBody);
    } catch {
      const message = response.ok
        ? "API returned a non-JSON response. Make sure the Vercel serverless API is running."
        : `Request failed with a non-JSON response (${response.status}).`;

      throw new ApiError(message, endpoint, response.status, "parse_response", {
        contentType,
        preview: rawBody.slice(0, 180)
      });
    }
  }

  if (!response.ok) {
    const body = isObject(data) ? (data as ErrorResponseBody) : {};
    const message = typeof body.error === "string" ? body.error : "Request failed";
    const phase = typeof body.phase === "string" ? body.phase : undefined;
    throw new ApiError(message, endpoint, response.status, phase, body.details);
  }

  return data as T;
};

const assertFieldConfigResponse = (data: FieldConfigResponse): FieldConfigResponse => {
  if (!Array.isArray(data.fields)) {
    throw new ApiError(
      "Field config API did not return a fields array.",
      "/api/admin/field-config",
      200,
      "validate_response",
      data
    );
  }

  return data;
};

export const extractResume = async (file: File): Promise<ExtractResponse> => {
  const form = new FormData();
  form.append("resume", file);

  const response = await fetch("/api/extract", {
    method: "POST",
    body: form
  });

  return readJson<ExtractResponse>(response);
};

export const saveCandidate = async (file: File, profile: CandidateProfile): Promise<SaveResponse> => {
  const form = new FormData();
  form.append("resume", file);
  form.append("profile", JSON.stringify(profile));

  const response = await fetch("/api/candidates", {
    method: "POST",
    body: form
  });

  return readJson<SaveResponse>(response);
};

export const searchCandidates = async (query: string): Promise<SearchResponse> => {
  const response = await fetch("/api/search", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      query,
      matchCount: 8,
      threshold: 0.2
    })
  });

  return readJson<SearchResponse>(response);
};

export const fetchFieldConfig = async (): Promise<FieldConfigResponse> => {
  const response = await fetch("/api/field-config");
  return assertFieldConfigResponse(await readJson<FieldConfigResponse>(response));
};

export const updateFieldConfig = async (fields: ResumeFieldConfig[]): Promise<FieldConfigResponse> => {
  const response = await fetch("/api/admin/field-config", {
    method: "PUT",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ fields })
  });

  return assertFieldConfigResponse(await readJson<FieldConfigResponse>(response));
};

export const fetchResumeUrl = async (candidateId: string, download = false): Promise<ResumeUrlResponse> => {
  const params = new URLSearchParams({
    candidateId,
    download: String(download)
  });
  const response = await fetch(`/api/resume-url?${params.toString()}`, {
    credentials: "same-origin"
  });
  return readJson<ResumeUrlResponse>(response);
};

export const fetchCurrentUser = async (): Promise<AuthResponse> => {
  const response = await fetch("/api/auth/me", {
    credentials: "same-origin"
  });
  return readJson<AuthResponse>(response);
};

export const logoutCurrentUser = async (): Promise<LogoutResponse> => {
  const response = await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin"
  });
  return readJson<LogoutResponse>(response);
};
