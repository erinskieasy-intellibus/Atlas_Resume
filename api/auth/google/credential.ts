import {
  clearGoogleCredentialNonceCookie,
  createLoginHintCookie,
  createSessionCookie,
  readGoogleCredentialNonce,
  upsertGoogleUser,
  verifyGoogleIdToken
} from "../../lib/auth.js";
import { badRequest, json, methodNotAllowed, serverError } from "../../lib/http.js";

interface CredentialRequestBody {
  credential?: unknown;
}

export async function POST(request: Request) {
  let phase = "google_credential_request";

  try {
    const body = (await request.json()) as CredentialRequestBody;
    const credential = typeof body.credential === "string" ? body.credential.trim() : "";
    if (!credential) {
      return badRequest("Google did not return a credential.", undefined, phase);
    }

    const nonce = readGoogleCredentialNonce(request);
    if (!nonce) {
      return badRequest("Google sign-in expired. Please try again.", undefined, "google_credential_nonce");
    }

    phase = "google_credential_verify";
    const claims = await verifyGoogleIdToken(credential, nonce);

    phase = "user_sync";
    const user = await upsertGoogleUser(claims);

    const response = json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        avatarUrl: user.avatar_url,
        isAdmin: user.is_admin
      }
    });
    response.headers.append("Set-Cookie", clearGoogleCredentialNonceCookie(request));
    response.headers.append("Set-Cookie", createSessionCookie(request, user.id));
    response.headers.append("Set-Cookie", createLoginHintCookie(request, user.id));
    return response;
  } catch (error) {
    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "POST") return POST(request);
    return methodNotAllowed(["POST"]);
  }
};
