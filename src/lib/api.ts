import type { CandidateProfile, StoredCandidate } from "../../shared/candidate";
import type { ResumeFieldConfig } from "../../shared/fieldConfig";
import type { JobPosting, JobPostingInput } from "../../shared/jobPosting";
import type { ContentPage, ContentPageInput, ContentType } from "../../shared/contentPage";

export interface ExtractResponse {
  profile: CandidateProfile;
  fieldConfig?: ResumeFieldConfig[];
  job: JobPosting;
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

export interface CaptchaConfigResponse {
  siteKey: string;
}

export interface JobPostingsResponse {
  jobs: JobPosting[];
}

export interface JobPostingResponse {
  job: JobPosting;
}

export interface ContentPagesResponse {
  pages: ContentPage[];
}

export interface ContentPageResponse {
  page: ContentPage;
}

export interface IntakeContextResponse {
  job: JobPosting;
}

export interface IntakeVerificationResponse {
  verified: boolean;
  expiresIn?: number;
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

export interface LoginAccountHint {
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
}

export interface LoginHintResponse {
  account: LoginAccountHint | null;
}

export interface GoogleCredentialConfigResponse {
  clientId: string;
  nonce: string;
}

export interface GoogleCredentialResponse {
  user: AuthUser;
}

export interface LogoutResponse {
  ok: boolean;
}

export interface BulkImportRecord {
  id: string;
  job_posting_id: string;
  status: string;
  total_files: number;
  uploaded_files: number;
  completed_files: number;
  failed_files: number;
  created_at: string;
  job_postings?: { title?: string } | null;
  deletion_error?: string | null;
}

export interface BulkImportFileRecord {
  id: string;
  queue_id: string;
  original_name: string;
  relative_path: string | null;
  size_bytes: number;
  status: string;
  phase: string | null;
  failure_stage: string | null;
  error_message: string | null;
  openai_batch_local_id: string | null;
  candidate_id: string | null;
  pause_requested: boolean;
  attempt_count: number;
  updated_at: string;
}

export interface BulkOpenAIBatchRecord {
  id: string;
  queue_id: string;
  attempt: number;
  openai_batch_id: string | null;
  status: string;
  request_count: number;
  request_completed: number;
  request_failed: number;
  submitted_at: string | null;
  completed_at: string | null;
}

export interface BulkImportQueueRecord {
  id: string;
  import_id: string;
  folder_name: string;
  relative_path: string;
  status: string;
  upload_complete: boolean;
  total_files: number;
  uploaded_files: number;
  parsed_files: number;
  completed_files: number;
  failed_files: number;
  retry_count: number;
  last_error: string | null;
}

export interface BulkPipelineSettings {
  id: number;
  version: number;
  engineMode: "off" | "running" | "draining";
  engineStartedAt: string | null;
  engineStoppedAt: string | null;
  drainRequestedAt: string | null;
  uploadConcurrency: number;
  uploadQueueWindow: number;
  parseEnabled: boolean;
  parseWorkers: number;
  parseClaimLimit: number;
  parseQueueWindow: number;
  submitEnabled: boolean;
  submitWorkers: number;
  pollEnabled: boolean;
  pollWorkers: number;
  pollClaimLimit: number;
  finalizeEnabled: boolean;
  finalizeWorkers: number;
  finalizeClaimLimit: number;
  maxActiveBatches: number;
  maxBatchEnqueuedTokens: number;
  lastDispatchedVersion: number;
  lastDispatchedAt: string | null;
  updatedAt: string | null;
}

export interface BulkPipelineStageMetrics {
  activeWorkers: number;
  configVersion: number;
  completedRuns: number;
  failedRuns: number;
  averageDurationMs: number;
}

export interface BulkPipelineHistoryPoint {
  at: string;
  parsed: number;
  submitted: number;
  ingested: number;
  finalized: number;
  failed: number;
}

export interface BulkPipelineSnapshot {
  settings: BulkPipelineSettings;
  engineState: "off" | "idle" | "working" | "draining" | "blocked";
  applied: boolean;
  stages: Record<"parse" | "submit" | "poll" | "finalize", BulkPipelineStageMetrics>;
  backlog: { parse: number; submit: number; poll: number; finalize: number; failed: number };
  queues: { total: number; parsing: number; ready: number; processing: number; finalizing: number; complete: number };
  openai: { activeBatches: number; activeQueues: number; queuedTokens: number; requestsCompleted: number; requestsFailed: number; byStatus: Record<string, number> };
  history: BulkPipelineHistoryPoint[];
  generatedAt: string;
}

export type SystemView = "resume-files" | "vector-store" | "api-health";

export interface SystemResumeFile {
  id: string;
  full_name: string | null;
  resume_file_name: string | null;
  resume_path: string | null;
  resume_mime_type: string | null;
  resume_size: number | null;
  created_at: string;
  job_postings?: { title?: string } | null;
}

export type SystemViewResponse =
  | { view: "resume-files"; files: SystemResumeFile[]; page: number; pageSize: number; total: number; generatedAt: string }
  | { view: "vector-store"; vectors: { candidates: number; embedded: number; missing: number; pending: number; failed: number; model: string; dimensions: number }; generatedAt: string }
  | { view: "api-health"; health: { ok: boolean; runtime: string; latencyMs: number; checks: Array<{ name: string; ok: boolean; detail: string }> }; generatedAt: string };

export interface BulkCliToken {
  id: string; name: string; token_prefix: string; created_at: string; expires_at: string | null; last_used_at: string | null; revoked_at: string | null;
}

export interface BulkSignedUpload {
  id: string;
  path: string;
  signedUrl: string;
}

export interface BigParserTestInput {
  name: string;
  email: string;
  role: string;
  notes: string;
  source: string;
}

export interface BigParserTestRow {
  rowId?: string;
  name?: string;
  email?: string;
  role?: string;
  notes?: string;
  source?: string;
  createdAt?: string;
  dataDictionary?: string;
}

export interface BigParserColumnDictionaryEntry {
  id: string;
  columnId: string;
  name: string;
  description: string;
  position: number;
  isBlank: boolean;
  tracked: boolean;
}

export interface BigParserTestResponse {
  gridId: string;
  columns: string[];
  dataDictionary: BigParserColumnDictionaryEntry[];
  missingColumns: string[];
  rows: BigParserTestRow[];
  refreshedAt: string;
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

export const extractResume = async (
  file: File,
  options: { jobPostingId: string; turnstileToken?: string }
): Promise<ExtractResponse> => {
  const form = new FormData();
  form.append("resume", file);
  form.append("jobPostingId", options.jobPostingId);
  if (options.turnstileToken) {
    form.append("turnstileToken", options.turnstileToken);
  }

  const response = await fetch("/api/extract", {
    method: "POST",
    body: form
  });

  return readJson<ExtractResponse>(response);
};

export const saveCandidate = async (
  file: File,
  profile: CandidateProfile,
  options: { jobPostingId: string; turnstileToken?: string }
): Promise<SaveResponse> => {
  const form = new FormData();
  form.append("resume", file);
  form.append("profile", JSON.stringify(profile));
  form.append("jobPostingId", options.jobPostingId);
  if (options.turnstileToken) {
    form.append("turnstileToken", options.turnstileToken);
  }

  const response = await fetch("/api/candidates", {
    method: "POST",
    body: form
  });

  return readJson<SaveResponse>(response);
};

export const searchCandidates = async (query: string, jobPostingId?: string | null): Promise<SearchResponse> => {
  const response = await fetch("/api/search", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      query,
      matchCount: 8,
      threshold: 0.2,
      jobPostingId: jobPostingId || null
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

export const fetchBulkImports = async (): Promise<{ imports: BulkImportRecord[] }> =>
  readJson(await fetch("/api/admin/bulk-imports", { credentials: "same-origin" }));

const bulkImportAction = async <T>(body: Record<string, unknown>): Promise<T> =>
  readJson(await fetch("/api/admin/bulk-imports", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }));

export const createBulkImport = (jobPostingId: string): Promise<{ import: BulkImportRecord }> =>
  bulkImportAction({ action: "create", jobPostingId });

export const signBulkUploads = (
  importId: string,
  files: Array<{ file: File; relativePath: string }>
): Promise<{ uploads: BulkSignedUpload[] }> =>
  bulkImportAction({
    action: "sign",
    importId,
    files: files.map(({ file, relativePath }) => ({ name: file.name, type: file.type, size: file.size, relativePath }))
  });

export const markBulkUploadsComplete = (importId: string, ids: string[]): Promise<{ ok: true }> =>
  bulkImportAction({ action: "uploaded", importId, files: ids });

export const finishBulkUpload = (importId: string): Promise<{ ok: true }> =>
  bulkImportAction({ action: "finish_upload", importId });

export const controlBulkImport = (action: "pause_import" | "resume_import" | "delete_import", importId: string): Promise<{ ok: true; message?: string }> =>
  bulkImportAction({ action, importId });

export const controlBulkImportFile = (action: "pause_file" | "resume_file" | "delete_file", importId: string, fileId: string): Promise<{ ok: true }> =>
  bulkImportAction({ action, importId, fileId });

export const controlBulkImportQueue = (action: "pause_queue" | "resume_queue" | "retry_queue" | "delete_queue", importId: string, queueId: string): Promise<{ ok: true; message?: string }> =>
  bulkImportAction({ action, importId, queueId });

export const fetchBulkImportDetail = async (importId: string, page = 1, status = "", queueId = ""): Promise<{ files: BulkImportFileRecord[]; batches: BulkOpenAIBatchRecord[]; queues: BulkImportQueueRecord[]; page: number; pageSize: number; total: number }> => {
  const params = new URLSearchParams({ importId, page: String(page), pageSize: "50" });
  if (status) params.set("status", status);
  if (queueId) params.set("queueId", queueId);
  return readJson(await fetch(`/api/admin/bulk-imports?${params}`, { credentials: "same-origin" }));
};

export const fetchBulkPipeline = async (): Promise<BulkPipelineSnapshot> =>
  readJson(await fetch("/api/admin/bulk-pipeline", { credentials: "same-origin" }));

export const fetchSystemView = async (view: SystemView, page = 1): Promise<SystemViewResponse> => {
  const params = new URLSearchParams({ view, page: String(page) });
  return readJson(await fetch(`/api/admin/system?${params}`, { credentials: "same-origin" }));
};

export const fetchContentPages = async (
  options: { slug?: string; contentType?: ContentType } = {}
): Promise<ContentPagesResponse> => {
  const params = new URLSearchParams();
  if (options.slug) params.set("slug", options.slug);
  if (options.contentType) params.set("type", options.contentType);
  return readJson(await fetch(`/api/content-pages?${params}`, { credentials: "same-origin" }));
};

export const fetchAdminContentPages = async (): Promise<ContentPagesResponse> =>
  readJson(await fetch("/api/admin/content-pages", { credentials: "same-origin" }));

export const saveContentPage = async (
  input: ContentPageInput,
  id?: string
): Promise<ContentPageResponse> =>
  readJson(await fetch("/api/admin/content-pages", {
    method: id ? "PUT" : "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(id ? { id, ...input } : input)
  }));

export const updateBulkPipelineSettings = async (settings: Partial<BulkPipelineSettings>): Promise<{ settings: BulkPipelineSettings; applied: boolean }> =>
  readJson(await fetch("/api/admin/bulk-pipeline", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings)
  }));

export const fetchBulkCliTokens = async (): Promise<{ tokens: BulkCliToken[] }> => readJson(await fetch("/api/admin/bulk-cli-tokens", { credentials: "same-origin" }));
export const createBulkCliToken = async (name: string, expiresInDays: number): Promise<{ token: BulkCliToken; secret: string }> => readJson(await fetch("/api/admin/bulk-cli-tokens", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", name, expiresInDays }) }));
export const revokeBulkCliToken = async (id: string): Promise<{ ok: true }> => readJson(await fetch("/api/admin/bulk-cli-tokens", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "revoke", id }) }));

export const fetchIntakeVerification = async (jobPostingId: string): Promise<IntakeVerificationResponse> => {
  const params = new URLSearchParams({ jobId: jobPostingId });
  const response = await fetch(`/api/intake-verification?${params.toString()}`, {
    credentials: "same-origin"
  });
  return readJson<IntakeVerificationResponse>(response);
};

export const verifyIntakeAccess = async (
  jobPostingId: string,
  turnstileToken: string
): Promise<IntakeVerificationResponse> => {
  const response = await fetch("/api/intake-verification", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ jobPostingId, turnstileToken })
  });
  return readJson<IntakeVerificationResponse>(response);
};

export const fetchLoginHint = async (): Promise<LoginHintResponse> => {
  const response = await fetch("/api/auth/account-hint", {
    credentials: "same-origin"
  });
  return readJson<LoginHintResponse>(response);
};

export const clearLoginHint = async (): Promise<LogoutResponse> => {
  const response = await fetch("/api/auth/account-hint", {
    method: "DELETE",
    credentials: "same-origin"
  });
  return readJson<LogoutResponse>(response);
};

export const fetchGoogleCredentialConfig = async (): Promise<GoogleCredentialConfigResponse> => {
  const response = await fetch("/api/auth/google/config", {
    credentials: "same-origin"
  });
  return readJson<GoogleCredentialConfigResponse>(response);
};

export const exchangeGoogleCredential = async (credential: string): Promise<GoogleCredentialResponse> => {
  const response = await fetch("/api/auth/google/credential", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ credential })
  });
  return readJson<GoogleCredentialResponse>(response);
};

export const logoutCurrentUser = async (): Promise<LogoutResponse> => {
  const response = await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin"
  });
  return readJson<LogoutResponse>(response);
};

export const fetchCaptchaConfig = async (): Promise<CaptchaConfigResponse> => {
  const response = await fetch("/api/captcha-config");
  return readJson<CaptchaConfigResponse>(response);
};

export const fetchJobPostings = async (): Promise<JobPostingsResponse> => {
  const response = await fetch("/api/job-postings", {
    credentials: "same-origin"
  });
  return readJson<JobPostingsResponse>(response);
};

export const saveJobPosting = async (
  input: JobPostingInput,
  id?: string | null
): Promise<JobPostingResponse> => {
  const response = await fetch("/api/job-postings", {
    method: id ? "PUT" : "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      id,
      ...input
    })
  });

  return readJson<JobPostingResponse>(response);
};

export const fetchIntakeContext = async (jobId: string): Promise<IntakeContextResponse> => {
  const params = new URLSearchParams({ jobId });
  const response = await fetch(`/api/intake-context?${params.toString()}`);
  return readJson<IntakeContextResponse>(response);
};

export const fetchBigParserTest = async (): Promise<BigParserTestResponse> => {
  const response = await fetch("/api/admin/bigparser-test", {
    credentials: "same-origin"
  });
  return readJson<BigParserTestResponse>(response);
};

export const setupBigParserTestColumns = async (): Promise<BigParserTestResponse> => {
  const response = await fetch("/api/admin/bigparser-test", {
    method: "PUT",
    credentials: "same-origin"
  });
  return readJson<BigParserTestResponse>(response);
};

export const renameBigParserColumn = async (input: {
  columnId: string;
  columnPosition: number;
  existingColumnName: string;
  name: string;
  description: string;
}): Promise<BigParserTestResponse> => {
  const response = await fetch("/api/admin/bigparser-test", {
    method: "PATCH",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      action: "rename_column",
      ...input
    })
  });
  return readJson<BigParserTestResponse>(response);
};

export const claimBigParserBlankColumn = async (input: {
  name: string;
  description: string;
}): Promise<BigParserTestResponse> => {
  const response = await fetch("/api/admin/bigparser-test", {
    method: "PATCH",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      action: "claim_blank_column",
      ...input
    })
  });
  return readJson<BigParserTestResponse>(response);
};

export const insertBigParserTestRow = async (input: BigParserTestInput): Promise<BigParserTestResponse> => {
  const response = await fetch("/api/admin/bigparser-test", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(input)
  });
  return readJson<BigParserTestResponse>(response);
};
