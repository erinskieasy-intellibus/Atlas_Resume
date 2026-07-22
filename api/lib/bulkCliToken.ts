import { createHash, timingSafeEqual } from "node:crypto";
import { createSupabaseAdmin } from "./supabaseAdmin.js";

export const hashBulkCliToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export async function authenticateBulkCliToken(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token.startsWith("atlas_cli_")) return null;
  const { client } = createSupabaseAdmin();
  const digest = hashBulkCliToken(token);
  const { data, error } = await client.from("bulk_cli_tokens").select("id, token_hash, created_by, expires_at, revoked_at").eq("token_hash", digest).maybeSingle();
  if (error || !data || data.revoked_at || (data.expires_at && new Date(data.expires_at).getTime() <= Date.now())) return null;
  const expected = Buffer.from(data.token_hash, "hex");
  const supplied = Buffer.from(digest, "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  await client.from("bulk_cli_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return { id: data.id, createdBy: data.created_by as string | null };
}
