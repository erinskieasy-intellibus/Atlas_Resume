import { getCurrentUser } from "../lib/auth.js";
import { json, methodNotAllowed, serverError } from "../lib/http.js";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser(request);

    return json({
      user: user
        ? {
            id: user.id,
            email: user.email,
            fullName: user.full_name,
            avatarUrl: user.avatar_url,
            isAdmin: user.is_admin
          }
        : null
    });
  } catch (error) {
    return serverError(error, "session_lookup");
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    return methodNotAllowed(["GET"]);
  }
};
