const readEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
};

export const getOpenAIConfig = () => ({
  apiKey: readEnv("OPENAI_API_KEY"),
  extractionModel: process.env.OPENAI_EXTRACTION_MODEL || "gpt-4.1-mini",
  embeddingModel: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small"
});

export const getSupabaseConfig = () => ({
  url: readEnv("SUPABASE_URL"),
  serviceRoleKey: readEnv("SUPABASE_SERVICE_ROLE_KEY"),
  resumeBucket: process.env.SUPABASE_RESUME_BUCKET || "resumes"
});

export const getMissingEnv = () =>
  [
    "OPENAI_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_RESUME_BUCKET"
  ].filter((name) => !process.env[name]);
