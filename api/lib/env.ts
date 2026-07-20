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
  embeddingModel: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
  maxActiveBatches: Math.min(100, Math.max(1, Number(process.env.OPENAI_MAX_ACTIVE_BATCHES || 40)))
});

export const getSupabaseConfig = () => ({
  url: readEnv("SUPABASE_URL"),
  serviceRoleKey: readEnv("SUPABASE_SERVICE_ROLE_KEY"),
  resumeBucket: process.env.SUPABASE_RESUME_BUCKET || "resumes"
});

export const getAuthConfig = () => ({
  googleClientId: readEnv("GOOGLE_CLIENT_ID"),
  googleClientSecret: readEnv("GOOGLE_CLIENT_SECRET"),
  sessionSecret: readEnv("AUTH_SESSION_SECRET"),
  appBaseUrl: process.env.APP_BASE_URL?.replace(/\/$/, "")
});

export const getTurnstileConfig = () => ({
  siteKey: readEnv("TURNSTILE_SITE_KEY"),
  secretKey: readEnv("TURNSTILE_SECRET_KEY")
});

export const getBigParserConfig = () => ({
  authId: readEnv("BIGPARSER_AUTH_ID"),
  baseUrl: (process.env.BIGPARSER_BASE_URL || "https://www.bigparser.com").replace(/\/$/, ""),
  testGridId: readEnv("BIGPARSER_TEST_GRID_ID")
});

export const getMissingEnv = () =>
  [
    "OPENAI_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_RESUME_BUCKET",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "AUTH_SESSION_SECRET",
    "TURNSTILE_SITE_KEY",
    "TURNSTILE_SECRET_KEY"
  ].filter((name) => !process.env[name]);
