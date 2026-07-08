import { getMissingEnv } from "./lib/env";
import { json } from "./lib/http";

export function GET() {
  const missing = getMissingEnv();

  return json({
    ok: missing.length === 0,
    runtime: "vercel-serverless",
    missing
  });
}
