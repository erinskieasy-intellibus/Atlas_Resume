import {
  clearOAuthStateCookie,
  createLoginHintCookie,
  createSessionCookie,
  exchangeGoogleCode,
  getRequestOrigin,
  readOAuthState,
  upsertGoogleUser,
  verifyGoogleIdToken
} from "../../lib/auth.js";
import { badRequest, methodNotAllowed, serverError } from "../../lib/http.js";

const redirectWithError = (request: Request, message: string) => {
  const headers = new Headers({
    Location: `${getRequestOrigin(request)}/?authError=${encodeURIComponent(message)}`
  });
  headers.append("Set-Cookie", clearOAuthStateCookie(request));

  return new Response(null, {
    status: 302,
    headers
  });
};

export async function GET(request: Request) {
  let phase = "google_callback";

  try {
    const url = new URL(request.url);
    const error = url.searchParams.get("error");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const savedState = readOAuthState(request);

    if (error) {
      return redirectWithError(request, "Google sign-in was cancelled.");
    }

    if (!code || !state) {
      return badRequest("Google sign-in did not return a code and state.", undefined, phase);
    }

    if (!savedState || savedState.state !== state) {
      return badRequest("Google sign-in state could not be verified.", undefined, "oauth_state");
    }

    phase = "google_token_exchange";
    const idToken = await exchangeGoogleCode(request, code);

    phase = "google_token_verify";
    const claims = await verifyGoogleIdToken(idToken, savedState.nonce);

    phase = "user_sync";
    const user = await upsertGoogleUser(claims);

    const headers = new Headers({
      Location: `${getRequestOrigin(request)}/`
    });
    headers.append("Set-Cookie", clearOAuthStateCookie(request));
    headers.append("Set-Cookie", createSessionCookie(request, user.id));
    headers.append("Set-Cookie", createLoginHintCookie(request, user.id));

    return new Response(null, {
      status: 302,
      headers
    });
  } catch (error) {
    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    return methodNotAllowed(["GET"]);
  }
};
