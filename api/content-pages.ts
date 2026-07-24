import { isContentType, type ContentType } from "../shared/contentPage.js";
import { listPublishedContentPages } from "./lib/contentPages.js";
import { badRequest, json, methodNotAllowed, serverError } from "./lib/http.js";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = url.searchParams.get("slug")?.trim().toLowerCase() || "";
  const requestedType = url.searchParams.get("type")?.trim().toLowerCase() || "";

  if (requestedType && !isContentType(requestedType)) {
    return badRequest("Unknown content type.", undefined, "content_pages_validate");
  }

  try {
    const pages = await listPublishedContentPages({
      slug: slug || undefined,
      contentType: requestedType ? requestedType as ContentType : undefined
    });
    return json({ pages });
  } catch (error) {
    return serverError(error, "content_pages_fetch");
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    return methodNotAllowed(["GET"]);
  }
};
