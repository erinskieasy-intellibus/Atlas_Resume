import { createOAuthStateCookie, getGoogleAuthUrl, getLoginHintUser } from "../../lib/auth.js";
import { methodNotAllowed, serverError } from "../../lib/http.js";

export async function GET(request: Request) {
  try {
    const intent = new URL(request.url).searchParams.get("intent");
    const hintedUser = intent === "continue" ? await getLoginHintUser(request) : null;
    const { state, nonce, cookie } = createOAuthStateCookie(request);
    const headers = new Headers({
      Location: getGoogleAuthUrl(
        request,
        state,
        nonce,
        hintedUser ? { loginHint: hintedUser.email } : { prompt: "select_account" }
      ).toString()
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
