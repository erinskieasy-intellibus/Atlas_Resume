export const JOB_POSTING_STATUSES = ["draft", "open", "closed", "archived"] as const;
export const JOB_WORK_ARRANGEMENTS = ["remote", "hybrid", "in-office"] as const;
export const JOB_EMPLOYMENT_TYPES = ["full-time", "part-time", "contract", "temporary", "internship"] as const;

export type JobPostingStatus = (typeof JOB_POSTING_STATUSES)[number];
export type JobWorkArrangement = (typeof JOB_WORK_ARRANGEMENTS)[number];
export type JobEmploymentType = (typeof JOB_EMPLOYMENT_TYPES)[number];

export interface JobPosting {
  id: string;
  title: string;
  shortDescription: string;
  externalPostUrl: string | null;
  workArrangement: JobWorkArrangement | null;
  employmentType: JobEmploymentType | null;
  isInternal: boolean;
  status: JobPostingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StoredJobPosting {
  id: string;
  title: string;
  short_description: string | null;
  external_post_url: string | null;
  work_arrangement: JobWorkArrangement | null;
  employment_type: JobEmploymentType | null;
  is_internal: boolean;
  status: JobPostingStatus;
  created_at: string;
  updated_at: string;
}

export interface JobPostingInput {
  title: string;
  shortDescription: string;
  externalPostUrl: string;
  workArrangement: JobWorkArrangement | "";
  employmentType: JobEmploymentType | "";
  isInternal: boolean;
  status: JobPostingStatus;
}

const cleanString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

export const isJobPostingStatus = (value: unknown): value is JobPostingStatus =>
  JOB_POSTING_STATUSES.includes(value as JobPostingStatus);
export const isJobWorkArrangement = (value: unknown): value is JobWorkArrangement =>
  JOB_WORK_ARRANGEMENTS.includes(value as JobWorkArrangement);
export const isJobEmploymentType = (value: unknown): value is JobEmploymentType =>
  JOB_EMPLOYMENT_TYPES.includes(value as JobEmploymentType);

export const emptyJobPostingInput = (): JobPostingInput => ({
  title: "",
  shortDescription: "",
  externalPostUrl: "",
  workArrangement: "",
  employmentType: "",
  isInternal: false,
  status: "open"
});

export const normalizeJobPostingInput = (value: unknown): JobPostingInput => {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const status = cleanString(record.status);

  return {
    title: cleanString(record.title).slice(0, 160),
    shortDescription: cleanString(record.shortDescription).slice(0, 20000),
    externalPostUrl: cleanString(record.externalPostUrl).slice(0, 2048),
    workArrangement: isJobWorkArrangement(cleanString(record.workArrangement))
      ? (cleanString(record.workArrangement) as JobWorkArrangement)
      : "",
    employmentType: isJobEmploymentType(cleanString(record.employmentType))
      ? (cleanString(record.employmentType) as JobEmploymentType)
      : "",
    isInternal: record.isInternal === true,
    status: isJobPostingStatus(status) ? status : "open"
  };
};

export const storedToJobPosting = (row: StoredJobPosting): JobPosting => ({
  id: row.id,
  title: row.title,
  shortDescription: row.short_description ?? "",
  externalPostUrl: row.external_post_url,
  workArrangement: isJobWorkArrangement(row.work_arrangement) ? row.work_arrangement : null,
  employmentType: isJobEmploymentType(row.employment_type) ? row.employment_type : null,
  isInternal: row.is_internal === true,
  status: isJobPostingStatus(row.status) ? row.status : "open",
  createdAt: row.created_at,
  updatedAt: row.updated_at
});
