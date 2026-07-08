import { createOAuthStateCookie, getGoogleAuthUrl } from "../../lib/auth.js";
import { methodNotAllowed, serverError } from "../../lib/http.js";

export async function GET(request: Request) {
  try {
    const { state, nonce, cookie } = createOAuthStateCookie(request);
    const headers = new Headers({
      Location: getGoogleAuthUrl(request, state, nonce).toString()
    });
    headers.append("Set-Cookie", cookie);

    return new Response(null, {
      status: 302,
      headers
    });
  } catch (error) {
    return serverError(error, "google_auth_start");
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    return methodNotAllowed(["GET"]);
  }
};
