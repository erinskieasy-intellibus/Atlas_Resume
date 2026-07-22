#!/usr/bin/env node
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, relative, resolve } from "node:path";

const args = process.argv.slice(2);
const value = (flag, fallback = "") => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : fallback; };
const has = (flag) => args.includes(flag);
const baseUrl = value("--url", process.env.ATLAS_URL || "").replace(/\/$/, "");
const token = value("--token", process.env.ATLAS_CLI_TOKEN || "");
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

const help = `Atlas Bulk Import CLI

Commands:
  node atlas-bulk-cli.mjs list --url <atlas-url> --token <token>
  node atlas-bulk-cli.mjs upload <folder> --job <job-id> [--concurrency 12]
  node atlas-bulk-cli.mjs status --import-id <uuid>

ATLAS_URL and ATLAS_CLI_TOKEN environment variables may replace --url and --token.
The bulk engine must be Running before upload begins. Requires Node.js 20 or newer.`;

const request = async (path, options = {}) => {
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Atlas returned HTTP ${response.status}`);
  return body;
};
const post = (body) => request("/api/cli/bulk-imports", { method: "POST", body: JSON.stringify(body) });

const scan = async (root) => {
  const found = [];
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const fullPath = resolve(directory, entry.name);
      if (entry.isDirectory()) await walk(fullPath);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".pdf")) {
        const details = await stat(fullPath);
        if (details.size > 0 && details.size <= 8 * 1024 * 1024) found.push({ fullPath, name: entry.name, relativePath: relative(root, fullPath).replace(/\\/g, "/"), size: details.size });
      }
    }
  };
  await walk(root);
  return found;
};

const main = async () => {
  if (has("--help") || has("-h") || !args.length) return console.log(help);
  if (!baseUrl || !token) throw new Error("Supply --url and --token, or set ATLAS_URL and ATLAS_CLI_TOKEN.");
  const command = args[0];
  if (command === "list") {
    const data = await request("/api/cli/bulk-imports");
    console.log(`Engine: ${data.engineMode}`);
    console.table(data.imports.map((item) => ({ id: item.id, status: item.status, files: item.total_files, complete: item.completed_files, failed: item.failed_files, job: item.job_postings?.title || "" })));
    console.log("Jobs:");
    console.table(data.jobs);
    return;
  }
  if (command === "status") {
    const id = value("--import-id");
    if (!id) throw new Error("status requires --import-id.");
    const data = await request(`/api/cli/bulk-imports?importId=${encodeURIComponent(id)}`);
    console.log(data.import);
    console.table(data.queues.map((queue) => ({ queue: queue.relative_path, status: queue.status, uploaded: `${queue.uploaded_files}/${queue.total_files}`, parsed: queue.parsed_files, complete: queue.completed_files, failed: queue.failed_files })));
    return;
  }
  if (command !== "upload") throw new Error(`Unknown command: ${command}`);
  const root = resolve(args[1] || "");
  const jobPostingId = value("--job");
  if (!jobPostingId) throw new Error("upload requires --job. Run list to see job ids.");
  if (!(await stat(root)).isDirectory()) throw new Error(`Not a directory: ${root}`);
  const files = await scan(root);
  console.log(`Found ${files.length.toLocaleString()} eligible PDFs under ${basename(root)}.`);
  if (has("--dry-run")) return;
  const created = await post({ action: "create", jobPostingId });
  const importId = created.import.id;
  console.log(`Import ID: ${importId}`);
  let completed = 0;
  for (let offset = 0; offset < files.length; offset += 100) {
    const chunk = files.slice(offset, offset + 100);
    const signed = await post({ action: "sign", importId, files: chunk.map(({ name, relativePath, size }) => ({ name, relativePath, size })) });
    const uploaded = [];
    for (let index = 0; index < signed.uploads.length; index += Number(value("--concurrency", "12"))) {
      const window = signed.uploads.slice(index, index + Number(value("--concurrency", "12")));
      const results = await Promise.all(window.map(async (target) => {
        const local = chunk.find((file) => file.relativePath === target.relativePath);
        if (!local) throw new Error(`Atlas returned an unknown upload path: ${target.relativePath}`);
        const response = await fetch(target.signedUrl, { method: "PUT", headers: { "content-type": "application/pdf" }, body: await readFile(local.fullPath) });
        if (!response.ok) throw new Error(`Upload failed for ${local.relativePath}: HTTP ${response.status}`);
        return target.id;
      }));
      uploaded.push(...results);
      completed += results.length;
      process.stdout.write(`\rUploaded ${completed.toLocaleString()} / ${files.length.toLocaleString()}`);
    }
    await post({ action: "uploaded", importId, fileIds: uploaded });
  }
  await post({ action: "finish_upload", importId });
  console.log(`\nUpload registration complete. Monitor with:\nnode atlas-bulk-cli.mjs status --import-id ${importId}`);
};

main().catch((error) => { console.error(`Atlas CLI: ${error.message}`); process.exitCode = 1; });
