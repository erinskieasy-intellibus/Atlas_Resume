import { getResumeFieldConfig } from "./lib/fieldConfigStore.js";
import { json, methodNotAllowed, serverError } from "./lib/http.js";

export async function GET() {
  try {
    return json({
      fields: await getResumeFieldConfig()
    });
  } catch (error) {
    return serverError(error, "field_config_fetch");
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET();
    return methodNotAllowed(["GET"]);
  }
};
