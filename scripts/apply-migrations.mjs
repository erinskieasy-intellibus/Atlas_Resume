import { readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const root = process.cwd();

const parseEnv = async () => {
  const env = await readFile(join(root, ".env.local"), "utf8");

  for (const line of env.split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const [key, ...rest] = line.split("=");
    process.env[key.trim()] = rest.join("=").trim();
  }
};

const run = async () => {
  await parseEnv();

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required in .env.local");
  }

  const client = new pg.Client({
    connectionString,
    ssl: {
      rejectUnauthorized: false
    }
  });

  await client.connect();

  try {
    for (const file of ["001_initial_schema.sql", "002_resume_field_config.sql"]) {
      const sql = await readFile(join(root, "supabase", "migrations", file), "utf8");
      await client.query(sql);
      console.log(`applied ${file}`);
    }
  } finally {
    await client.end();
  }
};

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
