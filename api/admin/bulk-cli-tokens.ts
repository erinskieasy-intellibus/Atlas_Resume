import { randomBytes, randomUUID } from "node:crypto";
import { requireAdminUser } from "../lib/auth.js";
import { hashBulkCliToken } from "../lib/bulkCliToken.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";
import { createSupabaseAdmin } from "../lib/supabaseAdmin.js";

const publicColumns = "id, name, token_prefix, created_at, expires_at, last_used_at, revoked_at";

export async function GET(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;
  const { client } = createSupabaseAdmin();
  const { data, error } = await client.from("bulk_cli_tokens").select(publicColumns).order("created_at", { ascending: false }).limit(100);
  if (error) return serverError(error, "bulk_cli_token_list");
  return json({ tokens: data || [] });
}

export async function POST(request: Request) {
  const user = await requireAdminUser(request);
  if (user instanceof Response) return user;
  try {
    const body = await request.json() as { action?: string; id?: string; name?: string; expiresInDays?: number };
    const { client } = createSupabaseAdmin();
    if (body.action === "revoke") {
      if (!body.id) return badRequest("Token id is required.");
      const { error } = await client.from("bulk_cli_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", body.id).is("revoked_at", null);
      if (error) throw error;
      return json({ ok: true });
    }
    if (body.action !== "create") return badRequest("Unknown token action.");
    const name = String(body.name || "Bulk import operator").trim().slice(0, 80);
    if (!name) return badRequest("Token name is required.");
    const days = Math.min(365, Math.max(1, Number(body.expiresInDays || 30)));
    const rawToken = `atlas_cli_${randomBytes(32).toString("base64url")}`;
    const row = {
      id: randomUUID(), name, token_prefix: rawToken.slice(0, 18), token_hash: hashBulkCliToken(rawToken), created_by: user.id,
      expires_at: new Date(Date.now() + days * 86400000).toISOString()
    };
    const { data, error } = await client.from("bulk_cli_tokens").insert(row).select(publicColumns).single();
    if (error) throw error;
    return json({ token: data, secret: rawToken }, { status: 201 });
  } catch (error) {
    return serverError(error, "bulk_cli_token_update");
  }
}

export default { fetch(request: Request) { return request.method === "GET" ? GET(request) : request.method === "POST" ? POST(request) : methodNotAllowed(["GET", "POST"]); } };
