import {
  LEGAL_PAGE_SLUGS,
  normalizeContentPageInput,
  storedToContentPage,
  type ContentPage,
  type ContentPageInput,
  type ContentType,
  type StoredContentPage
} from "../../shared/contentPage.js";
import { createSupabaseAdmin } from "./supabaseAdmin.js";

export const contentPageSelect =
  "id, slug, title, summary, body_markdown, content_type, sort_order, published, created_at, updated_at";

export const CONTENT_PAGE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CONTENT_PAGE_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const normalizeContentPayload = (value: unknown): ContentPageInput => {
  const input = normalizeContentPageInput(value);
  if (!input.title) throw new TypeError("Page title is required.");
  if (!CONTENT_PAGE_SLUG_PATTERN.test(input.slug)) {
    throw new TypeError("Slug must contain lowercase letters, numbers, and single hyphens only.");
  }
  if (input.contentType === "legal" && !LEGAL_PAGE_SLUGS.includes(input.slug as (typeof LEGAL_PAGE_SLUGS)[number])) {
    throw new TypeError("Legal pages must use one of the reserved footer slugs.");
  }
  return input;
};

export const listPublishedContentPages = async (
  options: { slug?: string; contentType?: ContentType } = {}
): Promise<ContentPage[]> => {
  const { client } = createSupabaseAdmin();
  let query = client
    .from("content_pages")
    .select(contentPageSelect)
    .eq("published", true)
    .order("sort_order")
    .order("title");

  if (options.slug) query = query.eq("slug", options.slug);
  if (options.contentType) query = query.eq("content_type", options.contentType);

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as StoredContentPage[]).map(storedToContentPage);
};

export const listAllContentPages = async (): Promise<ContentPage[]> => {
  const { client } = createSupabaseAdmin();
  const { data, error } = await client
    .from("content_pages")
    .select(contentPageSelect)
    .order("content_type")
    .order("sort_order")
    .order("title");

  if (error) throw new Error(error.message);
  return ((data ?? []) as StoredContentPage[]).map(storedToContentPage);
};

const toStoredInput = (input: ContentPageInput, updatedBy: string) => ({
  slug: input.slug,
  title: input.title,
  summary: input.summary,
  body_markdown: input.bodyMarkdown,
  content_type: input.contentType,
  sort_order: input.sortOrder,
  published: input.published,
  updated_by: updatedBy
});

export const createContentPage = async (
  input: ContentPageInput,
  updatedBy: string
): Promise<ContentPage> => {
  const { client } = createSupabaseAdmin();
  const { data, error } = await client
    .from("content_pages")
    .insert(toStoredInput(input, updatedBy))
    .select(contentPageSelect)
    .single();

  if (error) throw new Error(error.message);
  return storedToContentPage(data as StoredContentPage);
};

export const updateContentPage = async (
  id: string,
  input: ContentPageInput,
  updatedBy: string
): Promise<ContentPage | null> => {
  const { client } = createSupabaseAdmin();
  const { data, error } = await client
    .from("content_pages")
    .update(toStoredInput(input, updatedBy))
    .eq("id", id)
    .select(contentPageSelect)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data ? storedToContentPage(data as StoredContentPage) : null;
};
