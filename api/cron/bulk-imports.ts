import { json, unauthorized } from "../lib/http.js";

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return unauthorized("Invalid cron credential.");
  const origin = process.env.APP_BASE_URL?.replace(/\/$/, "") || new URL(request.url).origin;
  const secret = process.env.BULK_WORKER_SECRET;
  if (!secret) throw new Error("Missing required environment variable: BULK_WORKER_SECRET");
  const stages = [
    "cleanup_queue", "cleanup_import",
    "poll",
    ...Array(8).fill("submit"),
    ...Array(8).fill("finalize"),
    ...Array(12).fill("parse")
  ];
  const workers = await Promise.allSettled(stages.map((stage) => fetch(`${origin}/api/internal/bulk-worker?stage=${stage}`, { method: "POST", headers: { authorization: `Bearer ${secret}` } })));
  return json({ dispatched: workers.filter((result) => result.status === "fulfilled").length });
}
export default { fetch: GET };
