import { clearSessionCookie } from "../lib/auth.js";
import { json, methodNotAllowed } from "../lib/http.js";

export async function POST(request: Request) {
  return json(
    { ok: true },
    {
      headers: {
        "Set-Cookie": clearSessionCookie(request)
      }
    }
  );
}

export default {
  fetch(request: Request) {
    if (request.method === "POST") return POST(request);
    return methodNotAllowed(["POST"]);
  }
};
