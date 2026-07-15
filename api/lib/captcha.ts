import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { getAuthConfig, getTurnstileConfig } from "./env.js";
import { badRequest } from "./http.js";
import { getCurrentUser, getRequestOrigin } from "./auth.js";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const INTAKE_VERIFICATION_COOKIE = "atlas_intake_verification";
const INTAKE_VERIFICATION_MAX_AGE_SECONDS = 30 * 60;

interface TurnstileResponse {
  success?: boolean;
  "error-codes"?: string[];
}

interface IntakeVerificationPayload {
  jobId: string;
  exp: number;
}

const encodeBase64Url = (value: Buffer | string) => Buffer.from(value).toString("base64url");

const signValue = (value: string) =>
  createHmac("sha256", getAuthConfig().sessionSecret).update(value).digest("base64url");

const createSignedToken = (payload: IntakeVerificationPayload) => {
  const encoded = encodeBase64Url(JSON.stringify(payload));
  return `${encoded}.${signValue(encoded)}`;
};

const readSignedToken = (token: string | undefined): IntakeVerificationPayload | null => {
  if (!token) return null;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;

  const expected = signValue(encoded);
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (signatureBuffer.length !== expectedBuffer.length) return null;
  if (!timingSafeEqual(signatureBuffer, expectedBuffer)) return null;

  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as IntakeVerificationPayload;
  } catch {
    return null;
  }
};

const readCookie = (request: Request, name: string) => {
  const cookie = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!cookie) return undefined;

  try {
    return decodeURIComponent(cookie.slice(name.length + 1));
  } catch {
    return undefined;
  }
};

const isLocalOrigin = (origin: string) =>
  origin.startsWith("http://localhost") || origin.startsWith("http://127.0.0.1");

const getClientIp = (request: Request): string | undefined => {
  const cloudflareIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cloudflareIp) return cloudflareIp;

  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || undefined;
};

export const verifyTurnstileToken = async (request: Request, token: string): Promise<TurnstileResponse> => {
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

export const createIntakeVerificationCookie = (request: Request, jobId: string) => {
  const payload: IntakeVerificationPayload = {
    jobId,
    exp: Math.floor(Date.now() / 1000) + INTAKE_VERIFICATION_MAX_AGE_SECONDS
  };
  const secure = isLocalOrigin(getRequestOrigin(request)) ? "" : " Secure;";
  return `${INTAKE_VERIFICATION_COOKIE}=${encodeURIComponent(createSignedToken(payload))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${INTAKE_VERIFICATION_MAX_AGE_SECONDS};${secure}`;
};

export const hasIntakeVerification = (request: Request, jobId: string) => {
  const payload = readSignedToken(readCookie(request, INTAKE_VERIFICATION_COOKIE));
  return Boolean(payload && payload.jobId === jobId && payload.exp >= Math.floor(Date.now() / 1000));
};

export const getIntakeVerificationMaxAge = () => INTAKE_VERIFICATION_MAX_AGE_SECONDS;

export const requireCaptchaForAnonymousRequest = async (
  request: Request,
  form: FormData
): Promise<Response | null> => {
  const user = await getCurrentUser(request);
  if (user) return null;

  const jobPostingValue = form.get("jobPostingId");
  const jobPostingId = typeof jobPostingValue === "string" ? jobPostingValue.trim() : "";
  if (jobPostingId && hasIntakeVerification(request, jobPostingId)) return null;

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
