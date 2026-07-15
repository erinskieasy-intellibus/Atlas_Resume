import { clearLoginHintCookie, getLoginHintUser } from "../lib/auth.js";
import { json, methodNotAllowed, serverError } from "../lib/http.js";

export async function GET(request: Request) {
  try {
    const user = await getLoginHintUser(request);

    return json({
      account: user
        ? {
            email: user.email,
            fullName: user.full_name,
            avatarUrl: user.avatar_url
          }
        : null
    });
  } catch (error) {
    return serverError(error, "login_hint_lookup");
  }
}

export async function DELETE(request: Request) {
  const response = json({ ok: true });
  response.headers.append("Set-Cookie", clearLoginHintCookie(request));
  return response;
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    if (request.method === "DELETE") return DELETE(request);
    return methodNotAllowed(["GET", "DELETE"]);
  }
};
