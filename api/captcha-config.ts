import { getTurnstileConfig } from "./lib/env.js";
import { json, methodNotAllowed, serverError } from "./lib/http.js";

export function GET() {
  try {
    const config = getTurnstileConfig();
    return json({
      siteKey: config.siteKey
    });
  } catch (error) {
    return serverError(error, "captcha_config");
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET();
    return methodNotAllowed(["GET"]);
  }
};
