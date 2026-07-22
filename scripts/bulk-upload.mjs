import { createHash, randomUUID } from "node:crypto";
import { appendFile, copyFile, mkdir, readFile, readdir, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { clearScreenDown, cursorTo, emitKeypressEvents } from "node:readline";
import { createClient } from "@supabase/supabase-js";

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const STATE_DIR = ".atlas-bulk-upload";
const FAILED_DIR = "_failed";
const REGISTER_BATCH_SIZE = 100;
const HISTORY_LIMIT = 60;

const usage = `Atlas Resumes queue console

Usage:
  npm run bulk-upload -- --list-imports
  npm run bulk-upload -- <root-folder> [--import-id <uuid>] [options]
  npm run bulk-upload -- --watch-only --import-id <uuid>

Options:
  --import-id <uuid>      Resume an existing import; otherwise create Admin Upload
  --job-id <uuid>         Job posting used when creating an import
  --concurrency <1-64>    Concurrent Storage uploads (default: 24)
  --queue-window <1-32>   Folder queues uploaded concurrently (default: 8)
  --retries <1-10>        Upload attempts per file (default: 4)
  --dry-run               Scan and compare without changing cloud state
  --watch-only            Open the console without scanning or uploading
  --no-watch              Exit after uploads instead of keeping the console open
  --list-imports          List recent imports and exit
  --help                  Show this help

Console keys: Up/Down select queue, Left/Right browse history, L return live,
P pause/resume, R retry failures, D twice delete queue, F sync failures, Q exit.`;

const parseArgs = (argv) => {
  const options = { root: "", importId: "", jobId: "", concurrency: 24, concurrencyExplicit: false, queueWindow: 8, queueWindowExplicit: false, retries: 4, dryRun: false, watchOnly: false, watch: true, listImports: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--help" || value === "-h") options.help = true;
    else if (value === "--dry-run") options.dryRun = true;
    else if (value === "--watch-only") options.watchOnly = true;
    else if (value === "--no-watch") options.watch = false;
    else if (value === "--list-imports") options.listImports = true;
    else if (value === "--import-id") options.importId = argv[++index] || "";
    else if (value === "--job-id") options.jobId = argv[++index] || "";
    else if (value === "--concurrency") { options.concurrency = Number(argv[++index]); options.concurrencyExplicit = true; }
    else if (value === "--queue-window") { options.queueWindow = Number(argv[++index]); options.queueWindowExplicit = true; }
    else if (value === "--retries") options.retries = Number(argv[++index]);
    else if (value.startsWith("--")) throw new Error(`Unknown option: ${value}`);
    else if (!options.root) options.root = value;
    else throw new Error(`Unexpected argument: ${value}`);
  }
  if (!Number.isInteger(options.concurrency) || options.concurrency < 1 || options.concurrency > 64) throw new Error("--concurrency must be an integer from 1 to 64.");
  if (!Number.isInteger(options.queueWindow) || options.queueWindow < 1 || options.queueWindow > 32) throw new Error("--queue-window must be an integer from 1 to 32.");
  if (!Number.isInteger(options.retries) || options.retries < 1 || options.retries > 10) throw new Error("--retries must be an integer from 1 to 10.");
  return options;
};

const loadEnvFile = async (filePath) => {
  let source;
  try { source = await readFile(filePath, "utf8"); } catch (error) { if (error?.code === "ENOENT") return; throw error; }
  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const separator = trimmed.indexOf("=");
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value;
  }
};

const formatError = (error) => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") return [error.message, error.details, error.hint, error.code].filter(Boolean).join(" | ") || JSON.stringify(error);
  return String(error);
};
const sleep = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));
const normalizePath = (value) => value.split(sep).join("/").replace(/^\/+|\/+$/g, "");
const safeName = (value) => value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 160) || "resume.pdf";
const fileKey = (path, size) => `${path}\u0000${size}`;

const createAdminClient = async () => {
  await loadEnvFile(resolve(".env.local"));
  await loadEnvFile(resolve(".env"));
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
};

const fetchPages = async (factory) => {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await factory(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
};

const listImports = async (client) => {
  const { data, error } = await client.from("bulk_imports").select("id, status, total_files, uploaded_files, completed_files, failed_files, created_at, job_postings(title)").neq("status", "deleted").order("created_at", { ascending: false }).limit(25);
  if (error) throw error;
  console.table((data || []).map((item) => ({ import_id: item.id, job: item.job_postings?.title || "Bulk import", status: item.status, total: item.total_files, uploaded: item.uploaded_files, complete: item.completed_files, failed: item.failed_files, created: item.created_at })));
};

const ensureImport = async (client, options) => {
  if (options.importId) {
    const { data, error } = await client.from("bulk_imports").select("id, status, job_posting_id, job_postings(title)").eq("id", options.importId).single();
    if (error || !data) throw new Error(`Bulk import ${options.importId} was not found.`);
    return data;
  }
  let jobId = options.jobId;
  if (!jobId) {
    const { data: job, error } = await client.from("job_postings").select("id").eq("title", "Admin Upload").limit(1).maybeSingle();
    if (error || !job) throw new Error("Admin Upload job was not found. Pass --job-id explicitly.");
    jobId = job.id;
  }
  const { data: admin, error: adminError } = await client.from("users").select("id").eq("is_admin", true).limit(1).maybeSingle();
  if (adminError || !admin) throw new Error("No admin user exists to own the import.");
  const { data, error } = await client.from("bulk_imports").insert({ created_by: admin.id, job_posting_id: jobId, status: "uploading" }).select("id, status, job_posting_id, job_postings(title)").single();
  if (error) throw error;
  return data;
};

const scanRoot = async (root) => {
  const queues = new Map();
  const rejected = [];
  const rootName = basename(root);
  const visit = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name === FAILED_DIR) continue;
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) { await visit(fullPath); continue; }
      if (!entry.isFile()) continue;
      const info = await stat(fullPath);
      const localRelative = normalizePath(relative(root, fullPath));
      if (!entry.name.toLowerCase().endsWith(".pdf")) continue;
      const queuePath = normalizePath(dirname(localRelative)) === "." ? "__root__" : normalizePath(dirname(localRelative));
      if (info.size < 1 || info.size > MAX_FILE_BYTES) {
        rejected.push({ fullPath, relativePath: `${rootName}/${localRelative}`, queuePath, reason: info.size < 1 ? "empty" : "over_8_mb", size: info.size });
        continue;
      }
      if (!queues.has(queuePath)) queues.set(queuePath, { relativePath: queuePath, folderName: queuePath === "__root__" ? rootName : basename(queuePath), files: [] });
      queues.get(queuePath).files.push({ fullPath, relativePath: `${rootName}/${localRelative}`, originalName: entry.name, size: info.size, queuePath, remoteStatus: "new", id: "", objectPath: "" });
    }
  };
  await visit(root);
  return { queues: [...queues.values()].sort((a, b) => a.relativePath.localeCompare(b.relativePath)), rejected };
};

const queueSizeSummary = (queues) => {
  if (!queues.length) return "queue sizes: none";
  const sizes = queues.map((queue) => queue.files.length).sort((a, b) => a - b);
  const average = Math.round(sizes.reduce((sum, size) => sum + size, 0) / sizes.length);
  const median = sizes[Math.floor(sizes.length / 2)];
  return `queue sizes: min ${sizes[0]}, median ${median}, average ${average}, max ${sizes[sizes.length - 1]}`;
};

const retryOperation = async (operation, attempts) => {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try { return await operation(); } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(600 * (2 ** (attempt - 1)) + Math.floor(Math.random() * 300));
    }
  }
  throw lastError;
};

const registerQueues = async (client, importId, scanned, dryRun) => {
  const remoteFiles = await fetchPages((from, to) => client.from("bulk_import_files").select("id, queue_id, relative_path, object_path, size_bytes, status, failure_stage").eq("import_id", importId).order("created_at").range(from, to));
  const remoteByKey = new Map(remoteFiles.map((file) => [fileKey(file.relative_path, Number(file.size_bytes)), file]));
  const { data: existingQueues, error } = await client.from("bulk_import_queues").select("*").eq("import_id", importId).neq("status", "deleted").order("relative_path");
  if (error) throw error;
  const remoteQueues = new Map((existingQueues || []).map((queue) => [queue.relative_path, queue]));
  let existing = 0;
  let missing = 0;
  for (const queue of scanned.queues) {
    queue.remote = remoteQueues.get(queue.relativePath) || null;
    for (const file of queue.files) remoteByKey.has(fileKey(file.relativePath, file.size)) ? existing++ : missing++;
  }
  console.log(`${scanned.queues.length.toLocaleString()} queues; ${existing.toLocaleString()} registered files; ${missing.toLocaleString()} new files.`);
  if (dryRun) return;

  for (const queue of scanned.queues) {
    if (!queue.remote) {
      const { data, error: insertError } = await client.from("bulk_import_queues").insert({ import_id: importId, folder_name: queue.folderName, relative_path: queue.relativePath, status: "uploading" }).select("*").single();
      if (insertError) throw insertError;
      queue.remote = data;
    }
    const newRows = [];
    for (const file of queue.files) {
      const existingFile = remoteByKey.get(fileKey(file.relativePath, file.size));
      if (existingFile) {
        Object.assign(file, { id: existingFile.id, objectPath: existingFile.object_path, remoteStatus: existingFile.status, failureStage: existingFile.failure_stage });
      } else {
        const id = randomUUID();
        const objectPath = `bulk/${importId}/${queue.remote.id}/${id}/${safeName(file.originalName)}`;
        Object.assign(file, { id, objectPath, remoteStatus: "pending_upload" });
        newRows.push({ id, import_id: importId, queue_id: queue.remote.id, original_name: file.originalName, relative_path: file.relativePath, object_path: objectPath, mime_type: "application/pdf", size_bytes: file.size, status: "pending_upload", phase: "cli_registered" });
      }
    }
    for (let offset = 0; offset < newRows.length; offset += REGISTER_BATCH_SIZE) {
      const { error: rowError } = await client.from("bulk_import_files").insert(newRows.slice(offset, offset + REGISTER_BATCH_SIZE));
      if (rowError) throw rowError;
    }
    if (!queue.files.some((file) => file.remoteStatus === "pending_upload")) {
      await client.from("bulk_import_queues").update({ upload_complete: true }).eq("id", queue.remote.id);
    }
    await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.remote.id });
  }
  await client.from("bulk_imports").update({ status: "queued" }).eq("id", importId).in("status", ["uploading", "complete"]);
};

const makeWindowedRoundRobinTasks = (queues, queueWindow) => {
  const pending = queues.map((queue) => ({ queue, files: queue.files.filter((file) => file.remoteStatus === "pending_upload"), cursor: 0 })).filter((item) => item.files.length);
  const tasks = [];
  for (let windowStart = 0; windowStart < pending.length; windowStart += queueWindow) {
    const window = pending.slice(windowStart, windowStart + queueWindow);
    let added = true;
    while (added) {
      added = false;
      for (const item of window) if (item.cursor < item.files.length) { tasks.push({ queue: item.queue, file: item.files[item.cursor++] }); added = true; }
    }
  }
  return tasks;
};

const runConsole = async ({ client, importId, root, scanned, concurrency, queueWindow, retries, watch }) => {
  const bucket = process.env.SUPABASE_RESUME_BUCKET || "resumes";
  const localByPath = new Map((scanned?.queues || []).flatMap((queue) => queue.files.map((file) => [file.relativePath, { queue, file }])));
  const tasks = makeWindowedRoundRobinTasks(scanned?.queues || [], queueWindow);
  const queueTasks = new Map((scanned?.queues || []).map((queue) => [queue.remote.id, queue.files]));
  let stopping = false;
  let selected = 0;
  let queues = [];
  let batches = [];
  let message = tasks.length ? `Uploading ${tasks.length.toLocaleString()} pending files.` : "No local uploads pending.";
  let pendingDelete = null;
  let historyOffset = 0;
  let terminalActive = false;
  let desiredUploadConcurrency = concurrency;
  let pipelineSettings = null;
  let activeWorkerCounts = {};
  const history = [];
  const copiedFailures = new Set();
  const activeUploads = new Map();

  const activeUploadCount = () => [...activeUploads.values()].reduce((total, count) => total + count, 0);

  const captureSnapshot = () => {
    if (historyOffset > 0) historyOffset += 1;
    history.push({ at: new Date(), queues: queues.map((queue) => ({ ...queue })), batches: batches.map((batch) => ({ ...batch })), message });
    if (history.length > HISTORY_LIMIT) history.shift();
    historyOffset = Math.min(historyOffset, Math.max(0, history.length - 1));
  };

  const copyFailure = async (record) => {
    const local = localByPath.get(record.relative_path);
    if (!root || !local || copiedFailures.has(record.id)) return;
    const stage = record.failure_stage || "unknown";
    const targetDirectory = join(root, FAILED_DIR, stage, local.queue.relativePath === "__root__" ? "root" : local.queue.relativePath);
    await mkdir(targetDirectory, { recursive: true });
    const target = join(targetDirectory, local.file.originalName);
    await copyFile(local.file.fullPath, target);
    await mkdir(resolve(STATE_DIR), { recursive: true });
    await appendFile(resolve(STATE_DIR, `${importId}-failures.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), queue: local.queue.relativePath, source: record.relative_path, copiedTo: target, stage, message: record.error_message, attempt: record.attempt_count })}\n`, "utf8");
    copiedFailures.add(record.id);
  };

  const syncFailures = async () => {
    const failed = await fetchPages((from, to) => client.from("bulk_import_files").select("id, relative_path, failure_stage, error_message, attempt_count").eq("import_id", importId).eq("status", "failed").order("created_at").range(from, to));
    for (const record of failed) await copyFailure(record);
    message = `Failure sync complete: ${failed.length.toLocaleString()} failed records.`;
  };

  const refresh = async () => {
    const [{ data: queueRows, error: queueError }, { data: batchRows, error: batchError }, settingsResponse, workersResponse] = await Promise.all([
      client.from("bulk_import_queues").select("*").eq("import_id", importId).neq("status", "deleted").order("relative_path"),
      client.from("bulk_openai_batches").select("queue_id, attempt, status, request_count, request_completed, request_failed, estimated_input_tokens, created_at").eq("import_id", importId).order("created_at", { ascending: false }),
      client.from("bulk_pipeline_settings").select("*").eq("id", 1).maybeSingle(),
      client.from("bulk_worker_runs").select("stage, config_version").eq("status", "running").gt("lease_expires_at", new Date().toISOString())
    ]);
    if (queueError || batchError) throw queueError || batchError;
    queues = queueRows || [];
    batches = batchRows || [];
    if (!settingsResponse.error && settingsResponse.data) {
      pipelineSettings = {
        ...settingsResponse.data,
        parse_workers: settingsResponse.data.parse_workers ?? Number(process.env.BULK_PARSE_WORKERS || 32),
        submit_workers: settingsResponse.data.submit_workers ?? Number(process.env.BULK_SUBMIT_WORKERS || 16),
        poll_workers: settingsResponse.data.poll_workers ?? Number(process.env.BULK_POLL_WORKERS || 8),
        finalize_workers: settingsResponse.data.finalize_workers ?? Number(process.env.BULK_FINALIZE_WORKERS || 16)
      };
      desiredUploadConcurrency = Number(pipelineSettings.upload_concurrency ?? concurrency);
    }
    if (!workersResponse.error) activeWorkerCounts = (workersResponse.data || []).reduce((counts, worker) => ({ ...counts, [worker.stage]: (counts[worker.stage] || 0) + 1 }), {});
    selected = Math.max(0, Math.min(selected, Math.max(0, queues.length - 1)));
    captureSnapshot();
  };

  const cancelQueueBatches = async (queueId) => {
    if (!process.env.OPENAI_API_KEY) return;
    const { data } = await client.from("bulk_openai_batches").select("id, openai_batch_id, status").eq("queue_id", queueId).in("status", ["validating", "in_progress", "finalizing"]);
    for (const batch of data || []) {
      if (!batch.openai_batch_id) continue;
      const response = await fetch(`https://api.openai.com/v1/batches/${batch.openai_batch_id}/cancel`, { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } });
      if (response.ok) await client.from("bulk_openai_batches").update({ status: "cancelling" }).eq("id", batch.id);
    }
  };

  const controlQueue = async (action) => {
    const queue = queues[selected];
    if (!queue) return;
    if (action === "pause") {
      await client.from("bulk_import_queues").update({ status: "paused", pause_requested: true }).eq("id", queue.id);
      await cancelQueueBatches(queue.id);
      message = `${queue.folder_name} paused; active OpenAI work is cancelling.`;
    } else if (action === "resume") {
      const paused = await fetchPages((from, to) => client.from("bulk_import_files").select("id, paused_from_status").eq("queue_id", queue.id).eq("status", "paused").range(from, to));
      for (const status of ["uploaded", "parsed", "extracted"]) {
        const ids = paused.filter((file) => (file.paused_from_status || "uploaded") === status).map((file) => file.id);
        if (ids.length) await client.from("bulk_import_files").update({ status, paused_from_status: null, pause_requested: false, phase: "resumed" }).in("id", ids);
      }
      await client.from("bulk_import_queues").update({ status: "queued", pause_requested: false, last_error: null }).eq("id", queue.id);
      await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      message = `${queue.folder_name} resumed.`;
    } else if (action === "retry") {
      const failed = await fetchPages((from, to) => client.from("bulk_import_files").select("id, relative_path, failure_stage").eq("queue_id", queue.id).eq("status", "failed").range(from, to));
      for (const [stage, status] of Object.entries({ upload: "pending_upload", parse: "uploaded", openai: "parsed", finalize: "extracted" })) {
        const ids = failed.filter((file) => (file.failure_stage || "parse") === stage).map((file) => file.id);
        if (ids.length) await client.from("bulk_import_files").update({ status, phase: "retry_queued", error_message: null, failure_stage: null, next_retry_at: null }).in("id", ids);
        if (stage === "upload") for (const file of failed.filter((item) => ids.includes(item.id))) {
          const local = localByPath.get(file.relative_path);
          if (local) { local.file.remoteStatus = "pending_upload"; tasks.push({ queue: local.queue, file: local.file }); }
        }
      }
      await client.from("bulk_import_queues").update({ status: queue.status === "paused" || queue.pause_requested ? "paused" : "queued", retry_count: Number(queue.retry_count || 0) + 1, last_error: null }).eq("id", queue.id);
      await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      message = `${failed.length.toLocaleString()} failures queued for retry.`;
    } else if (action === "delete") {
      await client.from("bulk_import_queues").update({ status: "deleting", delete_requested: true, pause_requested: true }).eq("id", queue.id);
      await cancelQueueBatches(queue.id);
      message = `${queue.folder_name} deletion queued; local source files were preserved.`;
    }
    await refresh();
  };

  const render = () => {
    if (!process.stdout.isTTY) return;
    const snapshot = historyOffset > 0 ? history[history.length - 1 - historyOffset] : history.at(-1);
    const displayQueues = snapshot?.queues || queues;
    const displayBatches = snapshot?.batches || batches;
    const batchByQueue = new Map();
    for (const batch of displayBatches) if (!batchByQueue.has(batch.queue_id)) batchByQueue.set(batch.queue_id, batch);
    const height = Math.max(6, (process.stdout.rows || 28) - 11);
    const displaySelected = Math.max(0, Math.min(selected, Math.max(0, displayQueues.length - 1)));
    const start = Math.max(0, Math.min(displaySelected - Math.floor(height / 2), Math.max(0, displayQueues.length - height)));
    const visible = displayQueues.slice(start, start + height);
    const mode = historyOffset > 0 ? `HISTORY ${historyOffset} pulls ago · ${snapshot.at.toLocaleTimeString()}` : `LIVE · ${snapshot?.at.toLocaleTimeString() || "connecting"}`;
    const activeBatchStatuses = new Set(["preparing", "validating", "in_progress", "finalizing", "cancelling", "completed"]);
    const activeBatches = displayBatches.filter((batch) => activeBatchStatuses.has(batch.status));
    const queuedTokens = activeBatches.reduce((total, batch) => total + Number(batch.estimated_input_tokens || 0), 0);
    const configVersion = Number(pipelineSettings?.version || 0);
    const appliedVersion = Number(pipelineSettings?.last_dispatched_version || 0);
    const lines = [`Atlas Resume Queue Console   ${mode}`, `import ${importId}   queues ${displayQueues.length}   uploads ${activeUploadCount()}/${desiredUploadConcurrency}   upload window ${queueWindow}`, "", "    Queue                         Upload       Parse        OpenAI       Finalize     Fail  Status"];
    lines.splice(2, 0, `Workers parse ${activeWorkerCounts.parse || 0}/${pipelineSettings?.parse_workers ?? "—"}   submit ${activeWorkerCounts.submit || 0}/${pipelineSettings?.submit_workers ?? "—"}   poll ${activeWorkerCounts.poll || 0}/${pipelineSettings?.poll_workers ?? "—"}   finalize ${activeWorkerCounts.finalize || 0}/${pipelineSettings?.finalize_workers ?? "—"}`);
    lines.splice(3, 0, `OpenAI active ${activeBatches.length}   estimated queued tokens ${(queuedTokens / 1_000_000).toFixed(1)}M   config v${configVersion || "—"} ${configVersion && appliedVersion >= configVersion ? "applied" : "pending"}`);
    visible.forEach((queue, offset) => {
      const index = start + offset;
      const batch = batchByQueue.get(queue.id);
      const marker = index === displaySelected ? ">" : " ";
      const name = queue.relative_path.slice(0, 29).padEnd(29);
      const progress = (a, b) => `${Number(a || 0)}/${Number(b || 0)}`.padEnd(12);
      const openai = batch ? `${batch.request_completed || 0}/${batch.request_count || 0}` : "—";
      lines.push(`${marker} ${name} ${progress(queue.uploaded_files, queue.total_files)} ${progress(queue.parsed_files, queue.total_files)} ${openai.padEnd(12)} ${progress(queue.completed_files, queue.total_files)} ${String(queue.failed_files || 0).padStart(4)}  ${queue.status}`);
    });
    lines.push("", historyOffset > 0 ? snapshot.message : message, "↑/↓ select   ←/→ history   L live   P pause/resume   R retry   D D delete   F failures   Q exit");
    cursorTo(process.stdout, 0, 0);
    clearScreenDown(process.stdout);
    process.stdout.write(lines.join("\n"));
  };

  await refresh();
  const leaveTerminal = () => {
    if (!terminalActive) return;
    process.stdout.write("\x1b[?25h\x1b[?1049l");
    terminalActive = false;
  };
  let handleKeypress;
  if (process.stdin.isTTY && watch) {
    process.stdout.write("\x1b[?1049h\x1b[?25l");
    terminalActive = true;
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    handleKeypress = (_text, key) => {
      void (async () => {
        try {
          if (key?.name === "up") selected = Math.max(0, selected - 1);
          else if (key?.name === "down") selected = Math.min(Math.max(0, (historyOffset > 0 ? history[history.length - 1 - historyOffset]?.queues.length : queues.length) - 1), selected + 1);
          else if (key?.name === "left") historyOffset = Math.min(Math.max(0, history.length - 1), historyOffset + 1);
          else if (key?.name === "right") historyOffset = Math.max(0, historyOffset - 1);
          else if (key?.name === "l") historyOffset = 0;
          else if (key?.name === "p") { historyOffset = 0; await controlQueue(queues[selected]?.status === "paused" ? "resume" : "pause"); }
          else if (key?.name === "r") { historyOffset = 0; await controlQueue("retry"); }
          else if (key?.name === "f") { historyOffset = 0; await syncFailures(); }
          else if (key?.name === "d") {
            historyOffset = 0;
            const id = queues[selected]?.id;
            if (pendingDelete?.id === id && Date.now() - pendingDelete.at < 5000) { pendingDelete = null; await controlQueue("delete"); }
            else { pendingDelete = { id, at: Date.now() }; message = `Press D again within 5 seconds to delete ${queues[selected]?.folder_name}.`; }
          } else if (key?.name === "q" || (key?.ctrl && key?.name === "c")) { historyOffset = 0; stopping = true; message = "Stopping after active uploads finish…"; }
          render();
        } catch (error) { message = formatError(error); render(); }
      })();
    };
    process.stdin.on("keypress", handleKeypress);
  }

  const finishQueueUpload = async (queue) => {
    const files = queueTasks.get(queue.remote.id) || [];
    if (files.some((file) => file.remoteStatus === "pending_upload") || (activeUploads.get(queue.remote.id) || 0) > 0) return;
    await client.from("bulk_import_queues").update({ upload_complete: true }).eq("id", queue.remote.id).eq("upload_complete", false);
    await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.remote.id });
  };

  const uploadOne = async () => {
      const task = tasks.shift();
      if (!task) return;
      const currentQueue = queues.find((queue) => queue.id === task.queue.remote.id) || task.queue.remote;
      if (currentQueue.status === "paused") {
        if (watch) tasks.push(task);
        await sleep(500);
        return;
      }
      if (["deleting", "deleted", "cancelled"].includes(currentQueue.status)) return;
      activeUploads.set(task.queue.remote.id, (activeUploads.get(task.queue.remote.id) || 0) + 1);
      try {
        await retryOperation(async () => {
          const buffer = await readFile(task.file.fullPath);
          const checksum = createHash("sha256").update(buffer).digest("hex");
          const upload = await client.storage.from(bucket).upload(task.file.objectPath, buffer, { contentType: "application/pdf", cacheControl: "3600", upsert: true });
          if (upload.error) throw upload.error;
          const update = await client.from("bulk_import_files").update({ status: "uploaded", phase: "queued", checksum_sha256: checksum, error_message: null, failure_stage: null }).eq("id", task.file.id).eq("status", "pending_upload");
          if (update.error) throw update.error;
        }, retries);
        task.file.remoteStatus = "uploaded";
      } catch (error) {
        task.file.remoteStatus = "failed";
        const messageText = formatError(error).slice(0, 1000);
        await client.from("bulk_import_files").update({ status: "failed", phase: "upload", failure_stage: "upload", error_message: messageText }).eq("id", task.file.id);
        await copyFailure({ id: task.file.id, relative_path: task.file.relativePath, failure_stage: "upload", error_message: messageText, attempt_count: retries });
      } finally {
        const remaining = (activeUploads.get(task.queue.remote.id) || 1) - 1;
        if (remaining > 0) activeUploads.set(task.queue.remote.id, remaining);
        else activeUploads.delete(task.queue.remote.id);
        await client.rpc("refresh_bulk_queue_counts", { target_queue_id: task.queue.remote.id });
        await finishQueueUpload(task.queue);
      }
  };

  const uploadController = async () => {
    const running = new Set();
    while (!stopping) {
      while (running.size < desiredUploadConcurrency && tasks.length) {
        const promise = uploadOne().finally(() => running.delete(promise));
        running.add(promise);
      }
      if (!watch && tasks.length === 0 && running.size === 0) return;
      await sleep(200);
    }
    await Promise.allSettled([...running]);
  };

  const poller = async () => {
    let failureTick = 0;
    while (!stopping) {
      try {
        await refresh();
        if (++failureTick % 5 === 0) await syncFailures();
        if (tasks.length === 0 && activeUploadCount() === 0 && !stopping) message = "Local uploads are settled. Server processing continues; press Q to close.";
        render();
      } catch (error) { message = formatError(error); render(); }
      await sleep(3000);
    }
  };

  try {
    render();
    const polling = watch ? poller() : Promise.resolve();
    await uploadController();
    if (!watch) stopping = true;
    await polling;
  } finally {
    if (handleKeypress) process.stdin.off("keypress", handleKeypress);
    if (process.stdin.isTTY && watch) { process.stdin.setRawMode(false); process.stdin.pause(); }
    leaveTerminal();
    process.stdout.write("\n");
  }
};

const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(usage); return; }
  const client = await createAdminClient();
  const { data: liveSettings } = await client.from("bulk_pipeline_settings").select("upload_concurrency, upload_queue_window, engine_mode").eq("id", 1).maybeSingle();
  if (liveSettings) {
    if (!options.concurrencyExplicit) options.concurrency = Number(liveSettings.upload_concurrency ?? options.concurrency);
    if (!options.queueWindowExplicit) options.queueWindow = Number(liveSettings.upload_queue_window ?? options.queueWindow);
  }
  if (options.listImports) { await listImports(client); return; }
  if (options.watchOnly && !options.importId) throw new Error("--watch-only requires --import-id.");
  if (!options.watchOnly && !options.root) throw new Error("A root folder is required. Use --help for examples.");
  if (!options.watchOnly && !options.dryRun && liveSettings?.engine_mode !== "running") throw new Error(`Bulk engine is ${liveSettings?.engine_mode || "off"}. Start it in Admin → Worker controls before creating or resuming uploads.`);

  if (options.dryRun && !options.importId) {
    const dryRoot = resolve(options.root);
    if (!(await stat(dryRoot)).isDirectory()) throw new Error(`Not a directory: ${dryRoot}`);
    const dryScan = await scanRoot(dryRoot);
    const eligible = dryScan.queues.reduce((total, queue) => total + queue.files.length, 0);
    console.log(`Dry run: ${eligible.toLocaleString()} eligible PDFs in ${dryScan.queues.length.toLocaleString()} queues; ${dryScan.rejected.length.toLocaleString()} PDFs excluded.`);
    console.log(queueSizeSummary(dryScan.queues));
    console.log("No import or file records were created. Pass --import-id to compare against an existing import.");
    return;
  }

  const targetImport = await ensureImport(client, options);
  console.log(`Import: ${targetImport.id} (${targetImport.job_postings?.title || "Admin Upload"})`);
  let root = "";
  let scanned = { queues: [], rejected: [] };
  if (!options.watchOnly) {
    root = resolve(options.root);
    if (!(await stat(root)).isDirectory()) throw new Error(`Not a directory: ${root}`);
    console.log(`Scanning ${root}…`);
    scanned = await scanRoot(root);
    const eligible = scanned.queues.reduce((total, queue) => total + queue.files.length, 0);
    console.log(`Found ${eligible.toLocaleString()} eligible PDFs in ${scanned.queues.length.toLocaleString()} queues; ${scanned.rejected.length.toLocaleString()} PDFs excluded.`);
    console.log(queueSizeSummary(scanned.queues));
    await registerQueues(client, targetImport.id, scanned, options.dryRun);
    if (options.dryRun) { console.log("Dry run complete. No rows or files changed."); return; }
  }
  await runConsole({ client, importId: targetImport.id, root, scanned, concurrency: options.concurrency, queueWindow: options.queueWindow, retries: options.retries, watch: options.watch });
};

main().catch((error) => { console.error(`Bulk upload failed: ${formatError(error)}`); process.exitCode = 1; });
