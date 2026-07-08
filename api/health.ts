import { getMissingEnv } from "./lib/env.js";
import { json, methodNotAllowed } from "./lib/http.js";

export function GET() {
  const missing = getMissingEnv();

  return json({
    ok: missing.length === 0,
    runtime: "vercel-serverless",
    missing
  });
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET();
    return methodNotAllowed(["GET"]);
  }
};
