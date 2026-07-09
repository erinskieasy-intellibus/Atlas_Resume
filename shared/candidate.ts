export const SENIORITY_OPTIONS = [
  "Entry",
  "Mid",
  "Senior",
  "Lead",
  "Manager",
  "Director",
  "Executive",
  "Unknown"
] as const;

export type Seniority = (typeof SENIORITY_OPTIONS)[number];

export interface CandidateSkill {
  name: string;
  category: string;
  evidence: string;
}

export interface CandidateExperience {
  company: string;
  title: string;
  startDate: string;
  endDate: string;
  summary: string;
  highlights: string[];
}

export interface CandidateEducation {
  institution: string;
  degree: string;
  field: string;
  year: string;
}

export interface CandidateManagementScope {
  peopleManaged: string;
  budget: string;
  regions: string[];
  functions: string[];
}

export interface CandidateLink {
  label: string;
  url: string;
}

export interface CandidateProfile {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  currentTitle: string;
  seniority: Seniority;
  yearsExperience: number | null;
  desiredRoles: string[];
  industries: string[];
  skills: CandidateSkill[];
  experience: CandidateExperience[];
  education: CandidateEducation[];
  certifications: string[];
  managementScope: CandidateManagementScope;
  links: CandidateLink[];
  summary: string;
  extractionNotes: string[];
}

export interface StoredCandidate {
  id: string;
  full_name: string;
  headline: string | null;
  current_title: string | null;
  seniority: Seniority | null;
  years_experience: number | null;
  location: string | null;
  email: string | null;
  phone: string | null;
  desired_roles: string[] | null;
  industries: string[] | null;
  skills: CandidateSkill[] | null;
  management_scope: CandidateManagementScope | null;
  education: CandidateEducation[] | null;
  certifications: string[] | null;
  extracted_profile: CandidateProfile | null;
  resume_file_name: string | null;
  resume_path: string | null;
  job_posting_id: string | null;
  job_title?: string | null;
  similarity?: number;
  created_at?: string;
}

const cleanString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const cleanStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map(cleanString).filter(Boolean).slice(0, 40)
    : [];

const cleanSkillArray = (value: unknown): CandidateSkill[] =>
  Array.isArray(value)
    ? value
        .map((item) => {
          const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          return {
            name: cleanString(record.name),
            category: cleanString(record.category) || "Other",
            evidence: cleanString(record.evidence)
          };
        })
        .filter((item) => item.name)
        .slice(0, 30)
    : [];

const cleanExperienceArray = (value: unknown): CandidateExperience[] =>
  Array.isArray(value)
    ? value
        .map((item) => {
          const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          return {
            company: cleanString(record.company),
            title: cleanString(record.title),
            startDate: cleanString(record.startDate),
            endDate: cleanString(record.endDate),
            summary: cleanString(record.summary),
            highlights: cleanStringArray(record.highlights).slice(0, 8)
          };
        })
        .filter((item) => item.company || item.title || item.summary)
        .slice(0, 12)
    : [];

const cleanEducationArray = (value: unknown): CandidateEducation[] =>
  Array.isArray(value)
    ? value
        .map((item) => {
          const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          return {
            institution: cleanString(record.institution),
            degree: cleanString(record.degree),
            field: cleanString(record.field),
            year: cleanString(record.year)
          };
        })
        .filter((item) => item.institution || item.degree || item.field)
        .slice(0, 8)
    : [];

const cleanLinks = (value: unknown): CandidateLink[] =>
  Array.isArray(value)
    ? value
        .map((item) => {
          const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          return {
            label: cleanString(record.label) || "Profile",
            url: cleanString(record.url)
          };
        })
        .filter((item) => item.url)
        .slice(0, 8)
    : [];

export const emptyCandidateProfile = (): CandidateProfile => ({
  fullName: "",
  email: "",
  phone: "",
  location: "",
  headline: "",
  currentTitle: "",
  seniority: "Unknown",
  yearsExperience: null,
  desiredRoles: [],
  industries: [],
  skills: [],
  experience: [],
  education: [],
  certifications: [],
  managementScope: {
    peopleManaged: "",
    budget: "",
    regions: [],
    functions: []
  },
  links: [],
  summary: "",
  extractionNotes: []
});

export const normalizeCandidateProfile = (value: unknown): CandidateProfile => {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const scope =
    record.managementScope && typeof record.managementScope === "object"
      ? (record.managementScope as Record<string, unknown>)
      : {};
  const seniority = cleanString(record.seniority);

  return {
    fullName: cleanString(record.fullName),
    email: cleanString(record.email),
    phone: cleanString(record.phone),
    location: cleanString(record.location),
    headline: cleanString(record.headline),
    currentTitle: cleanString(record.currentTitle),
    seniority: SENIORITY_OPTIONS.includes(seniority as Seniority) ? (seniority as Seniority) : "Unknown",
    yearsExperience:
      typeof record.yearsExperience === "number" && Number.isFinite(record.yearsExperience)
        ? Math.max(0, Math.round(record.yearsExperience * 10) / 10)
        : null,
    desiredRoles: cleanStringArray(record.desiredRoles),
    industries: cleanStringArray(record.industries),
    skills: cleanSkillArray(record.skills),
    experience: cleanExperienceArray(record.experience),
    education: cleanEducationArray(record.education),
    certifications: cleanStringArray(record.certifications),
    managementScope: {
      peopleManaged: cleanString(scope.peopleManaged),
      budget: cleanString(scope.budget),
      regions: cleanStringArray(scope.regions),
      functions: cleanStringArray(scope.functions)
    },
    links: cleanLinks(record.links),
    summary: cleanString(record.summary),
    extractionNotes: cleanStringArray(record.extractionNotes)
  };
};

export const splitListInput = (value: string): string[] =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

export const joinListInput = (value: string[] | null | undefined): string =>
  Array.isArray(value) ? value.join(", ") : "";

export const buildCandidateSearchDocument = (profile: CandidateProfile): string => {
  const skills = profile.skills.map((skill) => `${skill.name} (${skill.category}) ${skill.evidence}`).join("; ");
  const experience = profile.experience
    .map((role) => `${role.title} at ${role.company}. ${role.summary}. ${role.highlights.join("; ")}`)
    .join("\n");
  const education = profile.education
    .map((item) => `${item.degree} ${item.field} ${item.institution} ${item.year}`)
    .join("; ");
  const management = [
    profile.managementScope.peopleManaged,
    profile.managementScope.budget,
    profile.managementScope.functions.join(", "),
    profile.managementScope.regions.join(", ")
  ]
    .filter(Boolean)
    .join("; ");

  return [
    profile.fullName,
    profile.headline,
    profile.currentTitle,
    profile.seniority,
    profile.yearsExperience === null ? "" : `${profile.yearsExperience} years experience`,
    profile.location,
    `Desired roles: ${profile.desiredRoles.join(", ")}`,
    `Industries: ${profile.industries.join(", ")}`,
    `Skills: ${skills}`,
    `Management scope: ${management}`,
    `Experience: ${experience}`,
    `Education: ${education}`,
    `Certifications: ${profile.certifications.join(", ")}`,
    profile.summary
  ]
    .filter(Boolean)
    .join("\n");
};
