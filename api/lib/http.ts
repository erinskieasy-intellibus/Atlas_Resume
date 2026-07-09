export const json = (body: unknown, init: ResponseInit = {}) =>
  Response.json(body, {
    ...init,
    headers: {
      "Cache-Control": "no-store",
      ...init.headers
    }
  });

export const badRequest = (message: string, details?: unknown, phase?: string) =>
  json({ error: message, details, phase, status: 400 }, { status: 400 });

export const notFound = (message = "Record not found.", phase = "lookup") =>
  json({ error: message, phase, status: 404 }, { status: 404 });

export const unauthorized = (message = "Sign in with Google to continue.", phase = "auth_check") =>
  json({ error: message, phase, status: 401 }, { status: 401 });

export const forbidden = (message = "Admin access is required.", phase = "admin_check") =>
  json({ error: message, phase, status: 403 }, { status: 403 });

export const methodNotAllowed = (allowed: string[]) =>
  json(
    {
      error: `Method not allowed. Use ${allowed.join(" or ")}.`,
      phase: "method_check",
      status: 405
    },
    {
      status: 405,
      headers: {
        Allow: allowed.join(", ")
      }
    }
  );

export const serverError = (error: unknown, phase?: string, details?: unknown) =>
  json(
    {
      error: error instanceof Error ? error.message : "Unexpected server error",
      details,
      phase,
      status: 500
    },
    { status: 500 }
  );
