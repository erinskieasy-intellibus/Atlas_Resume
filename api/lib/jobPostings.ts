import {
  normalizeJobPostingInput,
  storedToJobPosting,
  type JobPosting,
  type JobPostingInput,
  type StoredJobPosting
} from "../../shared/jobPosting.js";
import { createSupabaseAdmin } from "./supabaseAdmin.js";

export const jobPostingSelect =
  "id, title, short_description, external_post_url, work_arrangement, employment_type, is_internal, status, created_at, updated_at";

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const normalizeExternalUrl = (value: string): string | null => {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("External post URL must start with http:// or https://.");
  }
  return url.toString();
};

export const normalizeJobPayload = (value: unknown): JobPostingInput => {
  const input = normalizeJobPostingInput(value);
  return {
    ...input,
    externalPostUrl: normalizeExternalUrl(input.externalPostUrl) ?? ""
  };
};

export const listJobPostings = async (
  options: { onlyOpen?: boolean; includeInternal?: boolean } = {}
): Promise<JobPosting[]> => {
  const { client: supabase } = createSupabaseAdmin();
  let query = supabase
    .from("job_postings")
    .select(jobPostingSelect)
    .order("created_at", { ascending: false });

  if (options.onlyOpen) {
    query = query.eq("status", "open");
  }
  if (!options.includeInternal) {
    query = query.eq("is_internal", false);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as StoredJobPosting[]).map(storedToJobPosting);
};

export const createJobPosting = async (input: JobPostingInput): Promise<JobPosting> => {
  const { client: supabase } = createSupabaseAdmin();
  const { data, error } = await supabase
    .from("job_postings")
    .insert({
      title: input.title,
      short_description: input.shortDescription,
      external_post_url: input.externalPostUrl || null,
      work_arrangement: input.workArrangement || null,
      employment_type: input.employmentType || null,
      is_internal: input.isInternal,
      status: input.status
    })
    .select(jobPostingSelect)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return storedToJobPosting(data as StoredJobPosting);
};

export const updateJobPosting = async (id: string, input: JobPostingInput): Promise<JobPosting | null> => {
  const { client: supabase } = createSupabaseAdmin();
  const { data, error } = await supabase
    .from("job_postings")
    .update({
      title: input.title,
      short_description: input.shortDescription,
      external_post_url: input.externalPostUrl || null,
      work_arrangement: input.workArrangement || null,
      employment_type: input.employmentType || null,
      is_internal: input.isInternal,
      status: input.status
    })
    .eq("id", id)
    .select(jobPostingSelect)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? storedToJobPosting(data as StoredJobPosting) : null;
};

export const getOpenJobPosting = async (
  id: string,
  options: { includeInternal?: boolean } = {}
): Promise<JobPosting | null> => {
  const { client: supabase } = createSupabaseAdmin();
  let query = supabase
    .from("job_postings")
    .select(jobPostingSelect)
    .eq("id", id)
    .eq("status", "open");

  if (!options.includeInternal) {
    query = query.eq("is_internal", false);
  }

  const { data, error } = await query.maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? storedToJobPosting(data as StoredJobPosting) : null;
};
