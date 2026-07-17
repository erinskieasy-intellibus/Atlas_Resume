import {
  type CandidateProfile,
  buildCandidateSearchDocument,
  normalizeCandidateProfile
} from "../../shared/candidate.js";
import {
  DEFAULT_FIELD_CONFIG,
  applyFieldConfigToProfile,
  fieldConfigInstruction,
  type ResumeFieldConfig
} from "../../shared/fieldConfig.js";
import { getOpenAIConfig } from "./env.js";

export const candidateJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "fullName",
    "email",
    "phone",
    "location",
    "headline",
    "currentTitle",
    "seniority",
    "yearsExperience",
    "desiredRoles",
    "industries",
    "skills",
    "experience",
    "education",
    "certifications",
    "managementScope",
    "links",
    "summary",
    "extractionNotes"
  ],
  properties: {
    fullName: { type: "string" },
    email: { type: "string" },
    phone: { type: "string" },
    location: { type: "string" },
    headline: { type: "string" },
    currentTitle: { type: "string" },
    seniority: {
      type: "string",
      enum: ["Entry", "Mid", "Senior", "Lead", "Manager", "Director", "Executive", "Unknown"]
    },
    yearsExperience: { anyOf: [{ type: "number" }, { type: "null" }] },
    desiredRoles: { type: "array", items: { type: "string" } },
    industries: { type: "array", items: { type: "string" } },
    skills: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "category", "evidence"],
        properties: {
          name: { type: "string" },
          category: { type: "string" },
          evidence: { type: "string" }
        }
      }
    },
    experience: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["company", "title", "startDate", "endDate", "summary", "highlights"],
        properties: {
          company: { type: "string" },
          title: { type: "string" },
          startDate: { type: "string" },
          endDate: { type: "string" },
          summary: { type: "string" },
          highlights: { type: "array", items: { type: "string" } }
        }
      }
    },
    education: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["institution", "degree", "field", "year"],
        properties: {
          institution: { type: "string" },
          degree: { type: "string" },
          field: { type: "string" },
          year: { type: "string" }
        }
      }
    },
    certifications: { type: "array", items: { type: "string" } },
    managementScope: {
      type: "object",
      additionalProperties: false,
      required: ["peopleManaged", "budget", "regions", "functions"],
      properties: {
        peopleManaged: { type: "string" },
        budget: { type: "string" },
        regions: { type: "array", items: { type: "string" } },
        functions: { type: "array", items: { type: "string" } }
      }
    },
    links: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "url"],
        properties: {
          label: { type: "string" },
          url: { type: "string" }
        }
      }
    },
    summary: { type: "string" },
    extractionNotes: { type: "array", items: { type: "string" } }
  }
} as const;

export const extractTextFromResponse = (payload: Record<string, unknown>): string => {
  if (typeof payload.output_text === "string") {
    return payload.output_text;
  }

  const output = Array.isArray(payload.output) ? payload.output : [];
  for (const item of output) {
    const content =
      item && typeof item === "object" && Array.isArray((item as Record<string, unknown>).content)
        ? ((item as Record<string, unknown>).content as unknown[])
        : [];

    for (const part of content) {
      if (part && typeof part === "object") {
        const text = (part as Record<string, unknown>).text;
        if (typeof text === "string") {
          return text;
        }
      }
    }
  }

  throw new Error("OpenAI response did not include JSON text.");
};

export const buildCandidateExtractionRequest = (
  resumeText: string,
  fileName: string,
  fieldConfig: ResumeFieldConfig[] = DEFAULT_FIELD_CONFIG
) => ({
  model: getOpenAIConfig().extractionModel,
  input: [
    {
      role: "system",
      content: [
        "You extract resume data for a recruiting database.",
        "Return only factual details visible in the resume.",
        "Use empty strings or empty arrays when data is missing.",
        "Do not infer protected class attributes.",
        fieldConfigInstruction(fieldConfig)
      ].join("\n")
    },
    { role: "user", content: `File name: ${fileName}\n\nResume text:\n${resumeText.slice(0, 42000)}` }
  ],
  text: { format: { type: "json_schema", name: "candidate_profile", schema: candidateJsonSchema, strict: true } }
});

export const parseCandidateExtractionResponse = (
  payload: Record<string, unknown>,
  fieldConfig: ResumeFieldConfig[] = DEFAULT_FIELD_CONFIG
) => applyFieldConfigToProfile(normalizeCandidateProfile(JSON.parse(extractTextFromResponse(payload))), fieldConfig);

export const extractCandidateProfile = async (
  resumeText: string,
  fileName: string,
  fieldConfig: ResumeFieldConfig[] = DEFAULT_FIELD_CONFIG
): Promise<CandidateProfile> => {
  const config = getOpenAIConfig();
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(buildCandidateExtractionRequest(resumeText, fileName, fieldConfig))
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI extraction failed: ${response.status} ${body}`);
  }

  const payload = (await response.json()) as Record<string, unknown>;
  return parseCandidateExtractionResponse(payload, fieldConfig);
};

export const createEmbedding = async (input: string): Promise<number[]> => {
  const config = getOpenAIConfig();

  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: config.embeddingModel,
      input,
      encoding_format: "float"
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI embedding failed: ${response.status} ${body}`);
  }

  const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
  const embedding = payload.data?.[0]?.embedding;
  if (!embedding?.length) {
    throw new Error("OpenAI embedding response did not include a vector.");
  }

  return embedding;
};

export const createCandidateEmbedding = (profile: CandidateProfile) =>
  createEmbedding(buildCandidateSearchDocument(profile));
