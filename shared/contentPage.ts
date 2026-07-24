export const CONTENT_TYPES = ["legal", "support"] as const;
export const LEGAL_PAGE_SLUGS = ["privacy-policy", "terms-of-use", "cookie-policy"] as const;

export type ContentType = (typeof CONTENT_TYPES)[number];
export type LegalPageSlug = (typeof LEGAL_PAGE_SLUGS)[number];
export type FooterContentView = LegalPageSlug | "support";

export interface ContentPage {
  id: string;
  slug: string;
  title: string;
  summary: string;
  bodyMarkdown: string;
  contentType: ContentType;
  sortOrder: number;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredContentPage {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body_markdown: string;
  content_type: ContentType;
  sort_order: number;
  published: boolean;
  created_at: string;
  updated_at: string;
}

export interface ContentPageInput {
  slug: string;
  title: string;
  summary: string;
  bodyMarkdown: string;
  contentType: ContentType;
  sortOrder: number;
  published: boolean;
}

const cleanString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

export const isContentType = (value: unknown): value is ContentType =>
  CONTENT_TYPES.includes(value as ContentType);

export const isFooterContentView = (value: unknown): value is FooterContentView =>
  value === "support" || LEGAL_PAGE_SLUGS.includes(value as LegalPageSlug);

export const emptyContentPageInput = (): ContentPageInput => ({
  slug: "",
  title: "",
  summary: "",
  bodyMarkdown: "",
  contentType: "support",
  sortOrder: 0,
  published: false
});

export const normalizeContentPageInput = (value: unknown): ContentPageInput => {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const parsedOrder = typeof record.sortOrder === "number"
    ? record.sortOrder
    : Number.parseInt(cleanString(record.sortOrder), 10);

  return {
    slug: cleanString(record.slug).toLowerCase().slice(0, 100),
    title: cleanString(record.title).slice(0, 160),
    summary: cleanString(record.summary).slice(0, 500),
    bodyMarkdown: cleanString(record.bodyMarkdown).slice(0, 100000),
    contentType: isContentType(record.contentType) ? record.contentType : "support",
    sortOrder: Number.isFinite(parsedOrder) ? Math.max(0, Math.min(100000, Math.trunc(parsedOrder))) : 0,
    published: record.published === true
  };
};

export const storedToContentPage = (row: StoredContentPage): ContentPage => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  summary: row.summary,
  bodyMarkdown: row.body_markdown,
  contentType: row.content_type,
  sortOrder: row.sort_order,
  published: row.published,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});
