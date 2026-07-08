import type { CandidateProfile } from "./candidate";

export type FieldValueType = "string" | "number" | "list" | "objectList" | "select" | "textarea";

export interface ResumeFieldConfig {
  fieldKey: string;
  label: string;
  groupName: string;
  valueType: FieldValueType;
  enabled: boolean;
  required: boolean;
  reviewOrder: number;
  helperText: string;
}

export interface StoredResumeFieldConfig {
  field_key: string;
  label: string;
  group_name: string;
  value_type: FieldValueType;
  enabled: boolean;
  required: boolean;
  review_order: number;
  helper_text: string | null;
  updated_at?: string;
}

export const DEFAULT_FIELD_CONFIG: ResumeFieldConfig[] = [
  {
    fieldKey: "fullName",
    label: "Full name",
    groupName: "Identity",
    valueType: "string",
    enabled: true,
    required: true,
    reviewOrder: 10,
    helperText: "Candidate name shown on search results."
  },
  {
    fieldKey: "currentTitle",
    label: "Current title",
    groupName: "Identity",
    valueType: "string",
    enabled: true,
    required: false,
    reviewOrder: 20,
    helperText: "Most recent or current role."
  },
  {
    fieldKey: "email",
    label: "Email",
    groupName: "Contact",
    valueType: "string",
    enabled: true,
    required: false,
    reviewOrder: 30,
    helperText: "Primary email address."
  },
  {
    fieldKey: "phone",
    label: "Phone",
    groupName: "Contact",
    valueType: "string",
    enabled: true,
    required: false,
    reviewOrder: 40,
    helperText: "Primary phone number."
  },
  {
    fieldKey: "location",
    label: "Location",
    groupName: "Contact",
    valueType: "string",
    enabled: true,
    required: false,
    reviewOrder: 50,
    helperText: "City, country, or remote preference visible in the resume."
  },
  {
    fieldKey: "seniority",
    label: "Seniority",
    groupName: "Role",
    valueType: "select",
    enabled: true,
    required: false,
    reviewOrder: 60,
    helperText: "Normalized seniority bucket."
  },
  {
    fieldKey: "yearsExperience",
    label: "Years experience",
    groupName: "Role",
    valueType: "number",
    enabled: true,
    required: false,
    reviewOrder: 70,
    helperText: "Estimated years of professional experience."
  },
  {
    fieldKey: "headline",
    label: "Headline",
    groupName: "Role",
    valueType: "string",
    enabled: true,
    required: false,
    reviewOrder: 80,
    helperText: "Short candidate positioning line."
  },
  {
    fieldKey: "desiredRoles",
    label: "Desired roles",
    groupName: "Role",
    valueType: "list",
    enabled: true,
    required: false,
    reviewOrder: 90,
    helperText: "Roles the candidate appears suited for."
  },
  {
    fieldKey: "industries",
    label: "Industries",
    groupName: "Role",
    valueType: "list",
    enabled: true,
    required: false,
    reviewOrder: 100,
    helperText: "Industry experience visible from the resume."
  },
  {
    fieldKey: "managementScope.functions",
    label: "Managed functions",
    groupName: "Management",
    valueType: "list",
    enabled: true,
    required: false,
    reviewOrder: 110,
    helperText: "Business functions led by the candidate."
  },
  {
    fieldKey: "managementScope.regions",
    label: "Regions",
    groupName: "Management",
    valueType: "list",
    enabled: true,
    required: false,
    reviewOrder: 120,
    helperText: "Geographies or markets managed."
  },
  {
    fieldKey: "managementScope.peopleManaged",
    label: "People managed",
    groupName: "Management",
    valueType: "string",
    enabled: true,
    required: false,
    reviewOrder: 130,
    helperText: "Team size or reporting scope."
  },
  {
    fieldKey: "managementScope.budget",
    label: "Budget scope",
    groupName: "Management",
    valueType: "string",
    enabled: true,
    required: false,
    reviewOrder: 140,
    helperText: "P&L, budget, or revenue responsibility."
  },
  {
    fieldKey: "summary",
    label: "Candidate summary",
    groupName: "Narrative",
    valueType: "textarea",
    enabled: true,
    required: false,
    reviewOrder: 150,
    helperText: "Concise profile summary for recruiter review."
  },
  {
    fieldKey: "certifications",
    label: "Certifications",
    groupName: "Credentials",
    valueType: "list",
    enabled: true,
    required: false,
    reviewOrder: 160,
    helperText: "Certifications, licenses, or credentials."
  },
  {
    fieldKey: "skills",
    label: "Skills",
    groupName: "Evidence",
    valueType: "objectList",
    enabled: true,
    required: false,
    reviewOrder: 170,
    helperText: "Skill tags with evidence from the resume."
  },
  {
    fieldKey: "experience",
    label: "Experience",
    groupName: "Evidence",
    valueType: "objectList",
    enabled: true,
    required: false,
    reviewOrder: 180,
    helperText: "Recent roles, companies, and highlights."
  },
  {
    fieldKey: "education",
    label: "Education",
    groupName: "Credentials",
    valueType: "objectList",
    enabled: true,
    required: false,
    reviewOrder: 190,
    helperText: "Degrees and institutions."
  },
  {
    fieldKey: "links",
    label: "Links",
    groupName: "Contact",
    valueType: "objectList",
    enabled: false,
    required: false,
    reviewOrder: 200,
    helperText: "LinkedIn, portfolio, or profile links."
  }
];

export const storedToFieldConfig = (row: StoredResumeFieldConfig): ResumeFieldConfig => ({
  fieldKey: row.field_key,
  label: row.label,
  groupName: row.group_name,
  valueType: row.value_type,
  enabled: row.enabled,
  required: row.required,
  reviewOrder: row.review_order,
  helperText: row.helper_text ?? ""
});

export const fieldConfigToStored = (config: ResumeFieldConfig): StoredResumeFieldConfig => ({
  field_key: config.fieldKey,
  label: config.label,
  group_name: config.groupName,
  value_type: config.valueType,
  enabled: config.enabled,
  required: config.required,
  review_order: config.reviewOrder,
  helper_text: config.helperText
});

export const mergeFieldConfig = (remote?: ResumeFieldConfig[] | null): ResumeFieldConfig[] => {
  const remoteFields = Array.isArray(remote) ? remote : [];
  const remoteByKey = new Map(remoteFields.map((field) => [field.fieldKey, field]));

  return DEFAULT_FIELD_CONFIG.map((field) => ({
    ...field,
    ...remoteByKey.get(field.fieldKey)
  })).sort((a, b) => a.reviewOrder - b.reviewOrder);
};

export const getEnabledFieldConfigs = (configs: ResumeFieldConfig[]): ResumeFieldConfig[] =>
  mergeFieldConfig(configs).filter((field) => field.enabled);

export const isFieldEnabled = (configs: ResumeFieldConfig[], fieldKey: string): boolean =>
  getEnabledFieldConfigs(configs).some((field) => field.fieldKey === fieldKey);

const emptyValueForField = (fieldKey: string): unknown => {
  if (fieldKey === "yearsExperience") return null;
  if (
    fieldKey === "desiredRoles" ||
    fieldKey === "industries" ||
    fieldKey === "certifications" ||
    fieldKey === "skills" ||
    fieldKey === "experience" ||
    fieldKey === "education" ||
    fieldKey === "links" ||
    fieldKey === "managementScope.regions" ||
    fieldKey === "managementScope.functions"
  ) {
    return [];
  }
  if (fieldKey === "seniority") return "Unknown";
  return "";
};

export const applyFieldConfigToProfile = (
  profile: CandidateProfile,
  configs: ResumeFieldConfig[]
): CandidateProfile => {
  const enabledKeys = new Set(getEnabledFieldConfigs(configs).map((field) => field.fieldKey));
  const next: CandidateProfile = {
    ...profile,
    desiredRoles: [...profile.desiredRoles],
    industries: [...profile.industries],
    skills: [...profile.skills],
    experience: [...profile.experience],
    education: [...profile.education],
    certifications: [...profile.certifications],
    links: [...profile.links],
    managementScope: {
      ...profile.managementScope,
      regions: [...profile.managementScope.regions],
      functions: [...profile.managementScope.functions]
    },
    extractionNotes: [...profile.extractionNotes]
  };

  for (const field of DEFAULT_FIELD_CONFIG) {
    if (enabledKeys.has(field.fieldKey)) continue;
    const value = emptyValueForField(field.fieldKey);

    if (field.fieldKey.startsWith("managementScope.")) {
      const key = field.fieldKey.replace("managementScope.", "") as keyof CandidateProfile["managementScope"];
      (next.managementScope[key] as unknown) = value;
    } else {
      (next[field.fieldKey as keyof CandidateProfile] as unknown) = value;
    }
  }

  return next;
};

export const fieldConfigInstruction = (configs: ResumeFieldConfig[]): string => {
  const enabled = getEnabledFieldConfigs(configs);
  const disabled = mergeFieldConfig(configs).filter((field) => !field.enabled);

  return [
    "Extraction settings:",
    `Prioritize these enabled review fields: ${enabled.map((field) => `${field.label} (${field.fieldKey})`).join(", ")}.`,
    disabled.length
      ? `Do not spend effort extracting these disabled review fields; return empty defaults for them when possible: ${disabled
          .map((field) => `${field.label} (${field.fieldKey})`)
          .join(", ")}.`
      : ""
  ]
    .filter(Boolean)
    .join("\n");
};
