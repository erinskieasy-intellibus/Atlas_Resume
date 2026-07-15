import {
  createHmac,
  createPublicKey,
  createVerify,
  randomBytes,
  timingSafeEqual
} from "node:crypto";
import type { JsonWebKey as NodeJsonWebKey } from "node:crypto";
import { getAuthConfig } from "./env.js";
import { forbidden, unauthorized } from "./http.js";
import { createSupabaseAdmin } from "./supabaseAdmin.js";

const SESSION_COOKIE = "atlas_session";
const OAUTH_STATE_COOKIE = "atlas_oauth_state";
const LOGIN_HINT_COOKIE = "atlas_login_hint";
const GOOGLE_CREDENTIAL_NONCE_COOKIE = "atlas_google_credential_nonce";
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const OAUTH_STATE_MAX_AGE_SECONDS = 10 * 60;
const LOGIN_HINT_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;
const GOOGLE_CREDENTIAL_NONCE_MAX_AGE_SECONDS = 10 * 60;

export interface AppUser {
  id: string;
  google_sub: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  is_admin: boolean;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

interface SessionPayload {
  userId: string;
  exp: number;
}

interface OAuthStatePayload {
  state: string;
  nonce: string;
  exp: number;
}

interface LoginHintPayload {
  userId: string;
  exp: number;
}

interface GoogleCredentialNoncePayload {
  nonce: string;
  exp: number;
}

interface GoogleAuthUrlOptions {
  loginHint?: string;
  prompt?: "select_account";
}

interface GoogleTokenResponse {
  id_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleIdClaims {
  iss?: string;
  aud?: string;
  exp?: number;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
  nonce?: string;
}

interface GoogleJwk extends NodeJsonWebKey {
  kid?: string;
  alg?: string;
}

const appUserSelect =
  "id, google_sub, email, full_name, avatar_url, is_admin, created_at, updated_at, last_login_at";

const encodeBase64Url = (value: Buffer | string) =>
  Buffer.from(value).toString("base64url");

const decodeBase64Url = (value: string) => Buffer.from(value, "base64url");

const parseJsonPart = <T>(value: string): T => JSON.parse(decodeBase64Url(value).toString("utf8")) as T;

const signValue = (value: string) =>
  createHmac("sha256", getAuthConfig().sessionSecret).update(value).digest("base64url");

const signedToken = (payload: unknown) => {
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  return `${encodedPayload}.${signValue(encodedPayload)}`;
};

const verifySignedToken = <T>(token: string | undefined): T | null => {
  if (!token) return null;

  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) return null;

  const expected = signValue(encodedPayload);
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (signatureBuffer.length !== expectedBuffer.length) return null;
  if (!timingSafeEqual(signatureBuffer, expectedBuffer)) return null;

  try {
    return parseJsonPart<T>(encodedPayload);
  } catch {
    return null;
  }
};

const parseCookies = (request: Request): Record<string, string> =>
  Object.fromEntries(
    (request.headers.get("cookie") ?? "")
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...rest] = part.split("=");
        return [name, decodeURIComponent(rest.join("="))];
      })
  );

const isLocalOrigin = (origin: string) =>
  origin.startsWith("http://localhost") || origin.startsWith("http://127.0.0.1");

const cookieBase = (request: Request, maxAgeSeconds: number) => {
  const origin = getRequestOrigin(request);
  const secure = isLocalOrigin(origin) ? "" : " Secure;";
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds};${secure}`;
};

const expiredCookie = (name: string, request: Request) =>
  `${name}=; ${cookieBase(request, 0)}`;

export const getRequestOrigin = (request: Request) => {
  const configuredOrigin = getAuthConfig().appBaseUrl;
  if (configuredOrigin) return configuredOrigin;

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) {
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    return `${forwardedProto}://${forwardedHost}`;
  }

  return new URL(request.url).origin;
};

export const getGoogleRedirectUri = (request: Request) =>
  `${getRequestOrigin(request)}/api/auth/google/callback`;

export const createOAuthStateCookie = (request: Request) => {
  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const payload: OAuthStatePayload = {
    state,
    nonce,
    exp: Math.floor(Date.now() / 1000) + OAUTH_STATE_MAX_AGE_SECONDS
  };

  return {
    state,
    nonce,
    cookie: `${OAUTH_STATE_COOKIE}=${encodeURIComponent(signedToken(payload))}; ${cookieBase(
      request,
      OAUTH_STATE_MAX_AGE_SECONDS
    )}`
  };
};

export const readOAuthState = (request: Request): OAuthStatePayload | null => {
  const payload = verifySignedToken<OAuthStatePayload>(parseCookies(request)[OAUTH_STATE_COOKIE]);
  if (!payload || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
};

export const clearOAuthStateCookie = (request: Request) => expiredCookie(OAUTH_STATE_COOKIE, request);

export const createSessionCookie = (request: Request, userId: string) => {
  const payload: SessionPayload = {
    userId,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS
  };

  return `${SESSION_COOKIE}=${encodeURIComponent(signedToken(payload))}; ${cookieBase(
    request,
    SESSION_MAX_AGE_SECONDS
  )}`;
};

export const clearSessionCookie = (request: Request) => expiredCookie(SESSION_COOKIE, request);

export const createLoginHintCookie = (request: Request, userId: string) => {
  const payload: LoginHintPayload = {
    userId,
    exp: Math.floor(Date.now() / 1000) + LOGIN_HINT_MAX_AGE_SECONDS
  };

  return `${LOGIN_HINT_COOKIE}=${encodeURIComponent(signedToken(payload))}; ${cookieBase(
    request,
    LOGIN_HINT_MAX_AGE_SECONDS
  )}`;
};

export const clearLoginHintCookie = (request: Request) => expiredCookie(LOGIN_HINT_COOKIE, request);

export const createGoogleCredentialConfig = (request: Request) => {
  const nonce = randomBytes(24).toString("base64url");
  const payload: GoogleCredentialNoncePayload = {
    nonce,
    exp: Math.floor(Date.now() / 1000) + GOOGLE_CREDENTIAL_NONCE_MAX_AGE_SECONDS
  };

  return {
    clientId: getAuthConfig().googleClientId,
    nonce,
    cookie: `${GOOGLE_CREDENTIAL_NONCE_COOKIE}=${encodeURIComponent(signedToken(payload))}; ${cookieBase(
      request,
      GOOGLE_CREDENTIAL_NONCE_MAX_AGE_SECONDS
    )}`
  };
};

export const readGoogleCredentialNonce = (request: Request) => {
  const payload = verifySignedToken<GoogleCredentialNoncePayload>(
    parseCookies(request)[GOOGLE_CREDENTIAL_NONCE_COOKIE]
  );
  if (!payload || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload.nonce;
};

export const clearGoogleCredentialNonceCookie = (request: Request) =>
  expiredCookie(GOOGLE_CREDENTIAL_NONCE_COOKIE, request);

export const getGoogleAuthUrl = (
  request: Request,
  state: string,
  nonce: string,
  options: GoogleAuthUrlOptions = { prompt: "select_account" }
) => {
  const config = getAuthConfig();
  const url = new URL(GOOGLE_AUTH_URL);

  url.searchParams.set("client_id", config.googleClientId);
  url.searchParams.set("redirect_uri", getGoogleRedirectUri(request));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  if (options.loginHint) url.searchParams.set("login_hint", options.loginHint);
  if (options.prompt) url.searchParams.set("prompt", options.prompt);

  return url;
};

export const exchangeGoogleCode = async (request: Request, code: string) => {
  const config = getAuthConfig();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: getGoogleRedirectUri(request),
      grant_type: "authorization_code"
    })
  });

  const data = (await response.json()) as GoogleTokenResponse;
  if (!response.ok || !data.id_token) {
    throw new Error(data.error_description || data.error || "Google token exchange failed.");
  }

  return data.id_token;
};

export const verifyGoogleIdToken = async (idToken: string, expectedNonce: string): Promise<GoogleIdClaims> => {
  const [encodedHeader, encodedPayload, encodedSignature] = idToken.split(".");
  if (!encodedHeader || !encodedPayload || !encodedSignature) {
    throw new Error("Google returned a malformed ID token.");
  }

  const header = parseJsonPart<{ alg?: string; kid?: string }>(encodedHeader);
  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Google ID token used an unexpected signing key.");
  }

  const jwksResponse = await fetch(GOOGLE_JWKS_URL);
  if (!jwksResponse.ok) {
    throw new Error("Unable to fetch Google signing keys.");
  }

  const jwks = (await jwksResponse.json()) as { keys?: GoogleJwk[] };
  const jwk = jwks.keys?.find((key) => key.kid === header.kid);
  if (!jwk) {
    throw new Error("Google signing key was not found.");
  }

  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();

  const validSignature = verifier.verify(
    createPublicKey({ key: jwk as NodeJsonWebKey, format: "jwk" }),
    decodeBase64Url(encodedSignature)
  );
  if (!validSignature) {
    throw new Error("Google ID token signature could not be verified.");
  }

  const claims = parseJsonPart<GoogleIdClaims>(encodedPayload);
  const now = Math.floor(Date.now() / 1000);
  const config = getAuthConfig();

  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") {
    throw new Error("Google ID token issuer is invalid.");
  }

  if (claims.aud !== config.googleClientId) {
    throw new Error("Google ID token audience does not match this app.");
  }

  if (!claims.exp || claims.exp <= now) {
    throw new Error("Google ID token has expired.");
  }

  if (!claims.sub || claims.nonce !== expectedNonce) {
    throw new Error("Google ID token did not match the login request.");
  }

  const emailVerified = claims.email_verified === true || claims.email_verified === "true";
  if (!claims.email || !emailVerified) {
    throw new Error("Google account email is not verified.");
  }

  return claims;
};

export const upsertGoogleUser = async (claims: GoogleIdClaims): Promise<AppUser> => {
  if (!claims.sub || !claims.email) {
    throw new Error("Google profile is missing required identity fields.");
  }

  const { client: supabase } = createSupabaseAdmin();
  const now = new Date().toISOString();
  const fullName = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : null;
  const avatarUrl = typeof claims.picture === "string" && claims.picture.trim() ? claims.picture.trim() : null;

  const { data: existing, error: lookupError } = await supabase
    .from("users")
    .select(appUserSelect)
    .eq("google_sub", claims.sub)
    .maybeSingle();

  if (lookupError) {
    throw new Error(lookupError.message);
  }

  if (existing) {
    const { data, error } = await supabase
      .from("users")
      .update({
        email: claims.email,
        full_name: fullName,
        avatar_url: avatarUrl,
        last_login_at: now
      })
      .eq("id", (existing as AppUser).id)
      .select(appUserSelect)
      .single();

    if (error) {
      throw new Error(error.message);
    }

    return data as AppUser;
  }

  const { data, error } = await supabase
    .from("users")
    .insert({
      google_sub: claims.sub,
      email: claims.email,
      full_name: fullName,
      avatar_url: avatarUrl,
      is_admin: false,
      last_login_at: now
    })
    .select(appUserSelect)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as AppUser;
};

const getUserById = async (userId: string): Promise<AppUser | null> => {
  const { client: supabase } = createSupabaseAdmin();
  const { data, error } = await supabase.from("users").select(appUserSelect).eq("id", userId).maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return (data as AppUser | null) ?? null;
};

export const getLoginHintUser = async (request: Request): Promise<AppUser | null> => {
  const payload = verifySignedToken<LoginHintPayload>(parseCookies(request)[LOGIN_HINT_COOKIE]);
  if (!payload || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return getUserById(payload.userId);
};

export const getCurrentUser = async (request: Request): Promise<AppUser | null> => {
  const payload = verifySignedToken<SessionPayload>(parseCookies(request)[SESSION_COOKIE]);
  if (!payload || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return getUserById(payload.userId);
};

export const requireAuthenticatedUser = async (request: Request): Promise<AppUser | Response> => {
  const user = await getCurrentUser(request);
  return user ?? unauthorized();
};

export const requireAdminUser = async (request: Request): Promise<AppUser | Response> => {
  const user = await requireAuthenticatedUser(request);
  if (user instanceof Response) return user;
  return user.is_admin ? user : forbidden();
};
