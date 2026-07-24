import { requireAdminUser } from "../lib/auth.js";
import {
  CONTENT_PAGE_UUID_PATTERN,
  createContentPage,
  listAllContentPages,
  normalizeContentPayload,
  updateContentPage
} from "../lib/contentPages.js";
import { badRequest, json, methodNotAllowed, notFound, serverError } from "../lib/http.js";

interface SaveContentPageRequest {
  id?: unknown;
}

export async function GET(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;

  try {
    return json({ pages: await listAllContentPages() });
  } catch (error) {
    return serverError(error, "admin_content_pages_fetch");
  }
}

export async function POST(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;

  try {
    const body = await request.json();
    return json({ page: await createContentPage(normalizeContentPayload(body), user.id) });
  } catch (error) {
    if (error instanceof TypeError) {
      return badRequest(error.message, undefined, "admin_content_pages_validate");
    }
    return serverError(error, "admin_content_pages_create");
  }
}

export async function PUT(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;

  try {
    const body = await request.json() as SaveContentPageRequest & Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!CONTENT_PAGE_UUID_PATTERN.test(id)) {
      return badRequest("Valid content page id is required.", undefined, "admin_content_pages_validate");
    }

    const page = await updateContentPage(id, normalizeContentPayload(body), user.id);
    if (!page) return notFound("Content page was not found.", "admin_content_pages_update");
    return json({ page });
  } catch (error) {
    if (error instanceof TypeError) {
      return badRequest(error.message, undefined, "admin_content_pages_validate");
    }
    return serverError(error, "admin_content_pages_update");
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
