import { readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import pg from "pg";

const root = process.cwd();
const requested = process.argv[2];
if (!requested || basename(requested) !== requested || !requested.endsWith(".sql")) throw new Error("Usage: npm run db:migrate:one -- <migration-file.sql>");

for (const line of (await readFile(join(root, ".env.local"), "utf8")).split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const [key, ...rest] = line.split("=");
  process.env[key.trim()] = rest.join("=").trim();
}
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required in .env.local");

const path = resolve(root, "supabase", "migrations", requested);
const expectedRoot = `${resolve(root, "supabase", "migrations")}\\`;
if (!path.startsWith(expectedRoot)) throw new Error("Migration must be inside supabase/migrations.");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query("begin");
  await client.query(await readFile(path, "utf8"));
  await client.query("commit");
  console.log(`applied ${requested}`);
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}
