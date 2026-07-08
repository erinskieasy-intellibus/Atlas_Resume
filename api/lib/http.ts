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
