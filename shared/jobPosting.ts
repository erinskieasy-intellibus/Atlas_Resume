export const JOB_POSTING_STATUSES = ["draft", "open", "closed", "archived"] as const;

export type JobPostingStatus = (typeof JOB_POSTING_STATUSES)[number];

export interface JobPosting {
  id: string;
  title: string;
  shortDescription: string;
  externalPostUrl: string | null;
  status: JobPostingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StoredJobPosting {
  id: string;
  title: string;
  short_description: string | null;
  external_post_url: string | null;
  status: JobPostingStatus;
  created_at: string;
  updated_at: string;
}

export interface JobPostingInput {
  title: string;
  shortDescription: string;
  externalPostUrl: string;
  status: JobPostingStatus;
}

const cleanString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

export const isJobPostingStatus = (value: unknown): value is JobPostingStatus =>
  JOB_POSTING_STATUSES.includes(value as JobPostingStatus);

export const emptyJobPostingInput = (): JobPostingInput => ({
  title: "",
  shortDescription: "",
  externalPostUrl: "",
  status: "open"
});

export const normalizeJobPostingInput = (value: unknown): JobPostingInput => {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const status = cleanString(record.status);

  return {
    title: cleanString(record.title).slice(0, 160),
    shortDescription: cleanString(record.shortDescription).slice(0, 4000),
    externalPostUrl: cleanString(record.externalPostUrl).slice(0, 2048),
    status: isJobPostingStatus(status) ? status : "open"
  };
};

export const storedToJobPosting = (row: StoredJobPosting): JobPosting => ({
  id: row.id,
  title: row.title,
  shortDescription: row.short_description ?? "",
  externalPostUrl: row.external_post_url,
  status: isJobPostingStatus(row.status) ? row.status : "open",
  createdAt: row.created_at,
  updatedAt: row.updated_at
});
