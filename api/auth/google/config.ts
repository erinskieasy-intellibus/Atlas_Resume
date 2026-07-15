import { createGoogleCredentialConfig } from "../../lib/auth.js";
import { json, methodNotAllowed, serverError } from "../../lib/http.js";

export async function GET(request: Request) {
  try {
    const config = createGoogleCredentialConfig(request);
    const response = json({ clientId: config.clientId, nonce: config.nonce });
    response.headers.append("Set-Cookie", config.cookie);
    return response;
  } catch (error) {
    return serverError(error, "google_credential_config");
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    return methodNotAllowed(["GET"]);
  }
};
