import { randomUUID } from "node:crypto";
import { getTurnstileConfig } from "./env.js";
import { badRequest } from "./http.js";
import { getCurrentUser } from "./auth.js";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

interface TurnstileResponse {
  success?: boolean;
  "error-codes"?: string[];
}

const getClientIp = (request: Request): string | undefined => {
  const cloudflareIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cloudflareIp) return cloudflareIp;

  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || undefined;
};

const verifyTurnstileToken = async (request: Request, token: string): Promise<TurnstileResponse> => {
  const config = getTurnstileConfig();
  const body = new URLSearchParams({
    secret: config.secretKey,
    response: token,
    idempotency_key: randomUUID()
  });
  const remoteIp = getClientIp(request);
  if (remoteIp) {
    body.set("remoteip", remoteIp);
  }

  const response = await fetch(SITEVERIFY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body
  });

  if (!response.ok) {
    return { success: false, "error-codes": [`siteverify-${response.status}`] };
  }

  return (await response.json()) as TurnstileResponse;
};

export const requireCaptchaForAnonymousRequest = async (
  request: Request,
  form: FormData
): Promise<Response | null> => {
  const user = await getCurrentUser(request);
  if (user) return null;

  const tokenValue = form.get("turnstileToken") ?? form.get("cf-turnstile-response");
  const token = typeof tokenValue === "string" ? tokenValue.trim() : "";

  if (!token) {
    return badRequest("Complete the verification challenge before continuing.", undefined, "captcha_required");
  }

  const result = await verifyTurnstileToken(request, token);
  if (!result.success) {
    return badRequest(
      "Verification failed. Refresh the challenge and try again.",
      { codes: result["error-codes"] ?? [] },
      "captcha_verify"
    );
  }

  return null;
};
