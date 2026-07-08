import {
  DEFAULT_FIELD_CONFIG,
  mergeFieldConfig,
  type ResumeFieldConfig
} from "../../shared/fieldConfig.js";
import { requireAdminUser } from "../lib/auth.js";
import { getResumeFieldConfig, saveResumeFieldConfig } from "../lib/fieldConfigStore.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";

interface SaveFieldConfigRequest {
  fields?: ResumeFieldConfig[];
}

const validFieldKeys = new Set(DEFAULT_FIELD_CONFIG.map((field) => field.fieldKey));

const normalizeIncomingFields = (fields: ResumeFieldConfig[]): ResumeFieldConfig[] =>
  mergeFieldConfig(
    fields
      .filter((field) => validFieldKeys.has(field.fieldKey))
      .map((field) => ({
        ...field,
        enabled: Boolean(field.enabled),
        required: Boolean(field.required),
        reviewOrder: Number.isFinite(Number(field.reviewOrder)) ? Number(field.reviewOrder) : 100,
        label: String(field.label || "").trim(),
        groupName: String(field.groupName || "").trim(),
        helperText: String(field.helperText || "").trim()
      }))
  );

export async function GET(request: Request) {
  const phase = "field_config_fetch";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    return json({
      fields: await getResumeFieldConfig()
    });
  } catch (error) {
    return serverError(error, phase);
  }
}

export async function PUT(request: Request) {
  let phase = "parse_request";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    const body = (await request.json()) as SaveFieldConfigRequest;

    if (!Array.isArray(body.fields)) {
      return badRequest("Expected `fields` array.", undefined, phase);
    }

    phase = "field_config_validate";
    const fields = normalizeIncomingFields(body.fields);

    phase = "field_config_save";
    return json({
      fields: await saveResumeFieldConfig(fields)
    });
  } catch (error) {
    return serverError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    if (request.method === "PUT") return PUT(request);
    return methodNotAllowed(["GET", "PUT"]);
  }
};
