import { randomUUID } from "node:crypto";
import { buildCandidateSearchDocument, type CandidateProfile } from "../../shared/candidate.js";
import { getOpenAIConfig } from "./env.js";
import { getResumeFieldConfig } from "./fieldConfigStore.js";
import { buildCandidateExtractionRequest, createCandidateEmbedding, parseCandidateExtractionResponse } from "./openai.js";
import { extractResumeText } from "./resumeText.js";
import { createSupabaseAdmin } from "./supabaseAdmin.js";

const openAI = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(`https://api.openai.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${getOpenAIConfig().apiKey}`, ...init.headers }
  });
  if (!response.ok) throw new Error(`OpenAI ${path} failed: ${response.status} ${(await response.text()).slice(0, 1000)}`);
  return response;
};

type ClaimedBulkFile = {
  id: string;
  import_id: string;
  queue_id: string;
  original_name: string;
  object_path: string;
  mime_type: string | null;
  size_bytes: number;
  extracted_profile: unknown;
};

export async function parseBulkFiles(limit = 4, activeQueueLimit = 8) {
  const { client, bucket } = createSupabaseAdmin();
  const { data: claimed, error: claimError } = await client.rpc("claim_bulk_files_for_parse", { claim_limit: limit, active_queue_limit: activeQueueLimit });
  if (claimError) throw claimError;
  if (!claimed?.length) return { claimed: 0, parsed: 0, failed: 0 };
  const claimedFiles = (claimed ?? []) as ClaimedBulkFile[];
  const results = await Promise.allSettled(claimedFiles.map(async (item) => {
    try {
      const download = await client.storage.from(bucket).download(item.object_path);
      if (download.error) throw download.error;
      const file = new File([await download.data.arrayBuffer()], item.original_name, { type: item.mime_type || "application/pdf" });
      const text = await extractResumeText(file);
      if (text.length < 120) throw new Error("PDF has too little extractable text; OCR is required.");
      const textPath = `bulk-text/${item.import_id}/${item.id}.txt`;
      const upload = await client.storage.from(bucket).upload(textPath, text, { contentType: "text/plain; charset=utf-8", upsert: true });
      if (upload.error) throw upload.error;
      const estimatedInputTokens = Math.ceil(text.length / 4) + 2_000;
      const { data: current } = await client.from("bulk_import_files").select("pause_requested").eq("id", item.id).single();
      const update = await client.from("bulk_import_files").update(current?.pause_requested
        ? { status: "paused", paused_from_status: "parsed", pause_requested: false, phase: "paused", text_path: textPath, estimated_input_tokens: estimatedInputTokens, lease_expires_at: null, error_message: null }
        : { status: "parsed", phase: "awaiting_batch", text_path: textPath, estimated_input_tokens: estimatedInputTokens, lease_expires_at: null, error_message: null, failure_stage: null }).eq("id", item.id).eq("status", "parsing");
      if (update.error) throw update.error;
    } catch (cause) {
      await client.from("bulk_import_files").update({ status: "failed", phase: "parse", failure_stage: "parse", lease_expires_at: null, error_message: cause instanceof Error ? cause.message.slice(0, 1000) : "Parse failed" }).eq("id", item.id);
      throw cause;
    } finally { await client.rpc("refresh_bulk_queue_counts", { target_queue_id: item.queue_id }); }
  }));
  return { claimed: results.length, parsed: results.filter((r) => r.status === "fulfilled").length, failed: results.filter((r) => r.status === "rejected").length };
}

export async function submitExtractionBatch(limit = 500, admission?: { maxActiveBatches: number; maxBatchEnqueuedTokens: number }) {
  const { client, bucket } = createSupabaseAdmin();
  const openAIConfig = getOpenAIConfig();
  const batchAdmission = admission ?? openAIConfig;
  const { data: claimedQueues, error: claimError } = await client.rpc("claim_bulk_queue_for_batch", {
    max_active_batches: batchAdmission.maxActiveBatches,
    max_enqueued_tokens: batchAdmission.maxBatchEnqueuedTokens
  });
  if (claimError) throw claimError;
  const queue = claimedQueues?.[0];
  if (!queue) return { submitted: 0 };
  let localBatchId: string | null = null;
  try {
    const { data: rows, error } = await client.from("bulk_import_files")
      .select("id, import_id, queue_id, original_name, text_path").eq("queue_id", queue.id).eq("status", "parsed").not("text_path", "is", null).order("created_at").limit(limit);
    if (error) throw error;
    if (!rows?.length) {
      await client.rpc("refresh_bulk_queue_counts", { target_queue_id: queue.id });
      return { submitted: 0 };
    }
    const fieldConfig = await getResumeFieldConfig();
    const lines: string[] = [];
    for (let offset = 0; offset < rows.length; offset += 25) {
      const wave = rows.slice(offset, offset + 25);
      const texts = await Promise.all(wave.map(async (row) => {
        const value = await client.storage.from(bucket).download(row.text_path!);
        if (value.error) throw value.error;
        return value.data.text();
      }));
      wave.forEach((row, index) => lines.push(JSON.stringify({ custom_id: row.id, method: "POST", url: "/v1/responses", body: buildCandidateExtractionRequest(texts[index], row.original_name, fieldConfig) })));
    }
    const jsonl = `${lines.join("\n")}\n`;
    const estimatedInputTokens = Math.ceil(Buffer.byteLength(jsonl, "utf8") / 4);
    localBatchId = randomUUID();
    const { count: previousAttempts } = await client.from("bulk_openai_batches").select("id", { count: "exact", head: true }).eq("queue_id", queue.id);
    const { error: batchRowError } = await client.from("bulk_openai_batches").insert({ id: localBatchId, import_id: queue.import_id, queue_id: queue.id, request_count: rows.length, estimated_input_tokens: estimatedInputTokens, attempt: (previousAttempts || 0) + 1 });
    if (batchRowError) throw batchRowError;
    const form = new FormData();
    form.append("purpose", "batch");
    form.append("file", new Blob([jsonl], { type: "application/jsonl" }), `resume-extraction-${localBatchId}.jsonl`);
    const inputFile = await (await openAI("/files", { method: "POST", body: form })).json() as { id: string };
    const batch = await (await openAI("/batches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input_file_id: inputFile.id, endpoint: "/v1/responses", completion_window: "24h", metadata: { atlas_import_id: queue.import_id, atlas_queue_id: queue.id, atlas_batch_id: localBatchId } }) })).json() as { id: string; status: string };
    await client.from("bulk_openai_batches").update({ openai_batch_id: batch.id, openai_input_file_id: inputFile.id, status: batch.status, submitted_at: new Date().toISOString() }).eq("id", localBatchId);
    await client.from("bulk_import_files").update({ status: "batch_submitted", phase: "openai_batch", openai_batch_local_id: localBatchId, lease_expires_at: null }).in("id", rows.map((row) => row.id)).eq("status", "parsed");
    await client.from("bulk_import_queues").update({ status: "processing" }).eq("id", queue.id);
    return { submitted: rows.length, batchId: batch.id, queueId: queue.id };
  } catch (cause) {
    if (localBatchId) await client.from("bulk_openai_batches").update({ status: "failed", error_message: cause instanceof Error ? cause.message.slice(0, 1000) : "Batch submission failed" }).eq("id", localBatchId);
    await client.from("bulk_import_queues").update({ status: "ready", last_error: cause instanceof Error ? cause.message.slice(0, 1000) : "Batch submission failed" }).eq("id", queue.id).eq("status", "batch_submitted");
    throw cause;
  }
}

type BatchOutputLine = { custom_id?: string; response?: { status_code?: number; body?: Record<string, unknown> }; error?: { message?: string } };

export async function pollExtractionBatches(limit = 1) {
  const { client } = createSupabaseAdmin();
  const { data: batches, error } = await client.rpc("claim_bulk_batches_for_poll", { claim_limit: limit });
  if (error) throw error;
  let ingested = 0;
  for (const stored of batches ?? []) {
    const remote = await (await openAI(`/batches/${stored.openai_batch_id}`)).json() as { status: string; output_file_id?: string; error_file_id?: string; request_counts?: { total?: number; completed?: number; failed?: number } };
    await client.from("bulk_openai_batches").update({ status: remote.status, openai_output_file_id: remote.output_file_id || null, request_completed: remote.request_counts?.completed || 0, request_failed: remote.request_counts?.failed || 0 }).eq("id", stored.id);
    if (["failed", "expired", "cancelled"].includes(remote.status)) {
      const { data: ownerQueue } = await client.from("bulk_import_queues").select("status, pause_requested, delete_requested").eq("id", stored.queue_id).single();
      if (ownerQueue?.status === "paused" || ownerQueue?.pause_requested) {
        await client.from("bulk_import_files").update({ status: "paused", paused_from_status: "parsed", phase: "paused", error_message: null }).eq("openai_batch_local_id", stored.id).eq("status", "batch_submitted");
      } else if (!ownerQueue?.delete_requested && ownerQueue?.status !== "deleting") {
        await client.from("bulk_import_files").update({ status: "failed", phase: "openai_batch", failure_stage: "openai", error_message: `OpenAI batch ${remote.status}.` }).eq("openai_batch_local_id", stored.id).eq("status", "batch_submitted");
      }
      await client.from("bulk_openai_batches").update({ status: `terminal_${remote.status}`, completed_at: new Date().toISOString(), poll_lease_expires_at: null }).eq("id", stored.id);
      await client.rpc("refresh_bulk_queue_counts", { target_queue_id: stored.queue_id });
      continue;
    }
    if (remote.status !== "completed") {
      await client.from("bulk_openai_batches").update({ poll_lease_expires_at: null }).eq("id", stored.id);
      continue;
    }
    const { data: ownerQueue } = await client.from("bulk_import_queues").select("status, pause_requested, delete_requested").eq("id", stored.queue_id).single();
    if (ownerQueue?.status === "paused" || ownerQueue?.status === "deleting" || ownerQueue?.pause_requested || ownerQueue?.delete_requested) {
      await client.from("bulk_openai_batches").update({ poll_lease_expires_at: null }).eq("id", stored.id);
      continue;
    }
    const output = remote.output_file_id ? await (await openAI(`/files/${remote.output_file_id}/content`)).text() : "";
    const fieldConfig = await getResumeFieldConfig();
    for (const raw of output.split(/\r?\n/).filter(Boolean)) {
      const line = JSON.parse(raw) as BatchOutputLine;
      if (!line.custom_id) continue;
      try {
        if (!line.response?.body || (line.response.status_code ?? 500) >= 400) throw new Error(line.error?.message || `Batch request failed (${line.response?.status_code || "unknown"})`);
        const profile = parseCandidateExtractionResponse(line.response.body, fieldConfig);
        await client.from("bulk_import_files").update({ status: "extracted", phase: "awaiting_embedding", extracted_profile: profile, error_message: null, failure_stage: null }).eq("id", line.custom_id).eq("status", "batch_submitted");
        ingested += 1;
      } catch (cause) {
        await client.from("bulk_import_files").update({ status: "failed", phase: "batch_result", failure_stage: "openai", error_message: cause instanceof Error ? cause.message.slice(0, 1000) : "Invalid batch result" }).eq("id", line.custom_id).eq("status", "batch_submitted");
      }
    }
    if (remote.error_file_id) {
      const errorOutput = await (await openAI(`/files/${remote.error_file_id}/content`)).text();
      for (const raw of errorOutput.split(/\r?\n/).filter(Boolean)) {
        const line = JSON.parse(raw) as BatchOutputLine;
        if (line.custom_id) await client.from("bulk_import_files").update({ status: "failed", phase: "batch_result", failure_stage: "openai", error_message: line.error?.message || "OpenAI batch request failed." }).eq("id", line.custom_id).eq("status", "batch_submitted");
      }
    }
    await client.from("bulk_import_files").update({ status: "failed", phase: "batch_result", failure_stage: "openai", error_message: "OpenAI batch returned no result for this document." }).eq("openai_batch_local_id", stored.id).eq("status", "batch_submitted");
    await client.from("bulk_openai_batches").update({ status: "ingested", completed_at: new Date().toISOString(), poll_lease_expires_at: null }).eq("id", stored.id);
    await client.rpc("refresh_bulk_queue_counts", { target_queue_id: stored.queue_id });
  }
  return { checked: batches?.length ?? 0, ingested };
}

export async function finalizeExtractedFiles(limit = 8) {
  const { client, bucket } = createSupabaseAdmin();
  const { data: rows, error } = await client.rpc("claim_bulk_files_for_finalize", { claim_limit: limit });
  if (error) throw error;
  if (!rows?.length) return { finalized: 0, failed: 0 };
  const claimedFiles = (rows ?? []) as ClaimedBulkFile[];
  const results = await Promise.allSettled(claimedFiles.map(async (item) => {
    try {
      const { data: existingCandidate } = await client.from("candidates").select("id").eq("source_file_id", item.id).maybeSingle();
      if (existingCandidate) {
        const recovered = await client.from("bulk_import_files").update({ status: "complete", phase: "complete", candidate_id: existingCandidate.id, extracted_profile: null, lease_expires_at: null }).eq("id", item.id).eq("status", "finalizing");
        if (recovered.error) throw recovered.error;
        return;
      }
      const profile = item.extracted_profile as CandidateProfile;
      if (!profile?.fullName) throw new Error("Extracted profile has no candidate name.");
      const embedding = await createCandidateEmbedding(profile);
      const { data: current } = await client.from("bulk_import_files").select("pause_requested").eq("id", item.id).single();
      if (current?.pause_requested) {
        await client.from("bulk_import_files").update({ status: "paused", paused_from_status: "extracted", pause_requested: false, phase: "paused" }).eq("id", item.id);
        return;
      }
      const candidateId = randomUUID();
      const { data: ownerImport, error: importError } = await client.from("bulk_imports").select("job_posting_id").eq("id", item.import_id).single();
      if (importError) throw importError;
      const { error: insertError } = await client.from("candidates").insert({ id: candidateId, source_import_id: item.import_id, source_queue_id: item.queue_id, source_file_id: item.id, full_name: profile.fullName, email: profile.email || null, phone: profile.phone || null, headline: profile.headline || null, current_title: profile.currentTitle || null, seniority: profile.seniority, years_experience: profile.yearsExperience, location: profile.location || null, desired_roles: profile.desiredRoles, industries: profile.industries, skills: profile.skills, management_scope: profile.managementScope, education: profile.education, certifications: profile.certifications, links: profile.links, summary: profile.summary || null, extraction_notes: profile.extractionNotes, extracted_profile: profile, search_document: buildCandidateSearchDocument(profile), embedding, resume_bucket: bucket, resume_path: item.object_path, resume_file_name: item.original_name, resume_mime_type: item.mime_type, resume_size: item.size_bytes, job_posting_id: ownerImport.job_posting_id });
      if (insertError) throw insertError;
      const complete = await client.from("bulk_import_files").update({ status: "complete", phase: "complete", candidate_id: candidateId, extracted_profile: null, lease_expires_at: null }).eq("id", item.id).eq("status", "finalizing");
      if (complete.error) throw complete.error;
    } catch (cause) {
      await client.from("bulk_import_files").update({ status: "failed", phase: "finalize", failure_stage: "finalize", lease_expires_at: null, error_message: cause instanceof Error ? cause.message.slice(0, 1000) : "Finalization failed" }).eq("id", item.id);
      throw cause;
    } finally { await client.rpc("refresh_bulk_queue_counts", { target_queue_id: item.queue_id }); }
  }));
  return { finalized: results.filter((r) => r.status === "fulfilled").length, failed: results.filter((r) => r.status === "rejected").length };
}

export async function cancelQueueOpenAIBatches(queueId: string) {
  const { client } = createSupabaseAdmin();
  const { data: batches, error } = await client.from("bulk_openai_batches").select("id, openai_batch_id, status")
    .eq("queue_id", queueId).in("status", ["validating", "in_progress", "finalizing", "cancelling"]);
  if (error) throw error;
  let cancelling = 0;
  for (const batch of batches ?? []) {
    if (!batch.openai_batch_id) continue;
    const remote = await (await openAI(
      batch.status === "cancelling" ? `/batches/${batch.openai_batch_id}` : `/batches/${batch.openai_batch_id}/cancel`,
      batch.status === "cancelling" ? {} : { method: "POST", headers: { "Content-Type": "application/json" } }
    )).json() as { status: string };
    await client.from("bulk_openai_batches").update({ status: remote.status }).eq("id", batch.id);
    if (remote.status === "cancelling") cancelling += 1;
  }
  return { batches: batches?.length ?? 0, cancelling };
}

export async function cleanupDeletedQueue() {
  const { client, bucket } = createSupabaseAdmin();
  const { data: target, error } = await client.from("bulk_import_queues").select("id, import_id").eq("status", "deleting").order("updated_at").limit(1).maybeSingle();
  if (error) throw error;
  if (!target) return { cleaned: 0 };
  try {
    const cancellation = await cancelQueueOpenAIBatches(target.id);
    if (cancellation.cancelling) return { cleaned: 0, waitingForOpenAI: true };

    await client.from("candidates").delete().eq("source_queue_id", target.id);
    const { data: files, error: fileError } = await client.from("bulk_import_files").select("id, object_path, text_path").eq("queue_id", target.id).limit(500);
    if (fileError) throw fileError;
    const paths = (files ?? []).flatMap((file) => [file.object_path, file.text_path]).filter((value): value is string => Boolean(value));
    if (paths.length) {
      const removal = await client.storage.from(bucket).remove(paths);
      if (removal.error) throw removal.error;
    }
    if (files?.length) {
      await client.from("bulk_import_files").delete().in("id", files.map((file) => file.id));
      return { cleaned: 0, removedFiles: files.length };
    }

    const { data: batches, error: batchError } = await client.from("bulk_openai_batches").select("id, openai_input_file_id, openai_output_file_id").eq("queue_id", target.id);
    if (batchError) throw batchError;
    for (const batch of batches ?? []) {
      for (const fileId of [batch.openai_input_file_id, batch.openai_output_file_id].filter(Boolean)) {
        try { await openAI(`/files/${fileId}`, { method: "DELETE" }); } catch { /* OpenAI files expire independently. */ }
      }
    }
    await client.from("bulk_openai_batches").delete().eq("queue_id", target.id);
    await client.from("bulk_import_queues").update({ status: "deleted", total_files: 0, uploaded_files: 0, parsed_files: 0, completed_files: 0, failed_files: 0, last_error: null }).eq("id", target.id);
    await client.rpc("refresh_bulk_import_counts", { target_import_id: target.import_id });
    return { cleaned: 1 };
  } catch (cause) {
    await client.from("bulk_import_queues").update({ last_error: cause instanceof Error ? cause.message.slice(0, 1000) : "Queue cleanup failed" }).eq("id", target.id);
    throw cause;
  }
}

export async function cleanupDeletedImport() {
  const { client, bucket } = createSupabaseAdmin();
  const { data: target, error } = await client.from("bulk_imports").select("id").eq("status", "deleting").order("updated_at").limit(1).maybeSingle();
  if (error) throw error;
  if (!target) return { cleaned: 0 };
  try {
    const { data: batches, error: batchError } = await client.from("bulk_openai_batches").select("*").eq("import_id", target.id);
    if (batchError) throw batchError;
    let waiting = false;
    for (const batch of batches ?? []) {
      if (batch.openai_batch_id && ["validating", "in_progress", "finalizing", "cancelling"].includes(batch.status)) {
        const remote = await (await openAI(
          batch.status === "cancelling" ? `/batches/${batch.openai_batch_id}` : `/batches/${batch.openai_batch_id}/cancel`,
          batch.status === "cancelling" ? {} : { method: "POST", headers: { "Content-Type": "application/json" } }
        )).json() as { status: string };
        await client.from("bulk_openai_batches").update({ status: remote.status }).eq("id", batch.id);
        if (remote.status === "cancelling") waiting = true;
      }
    }
    if (waiting) return { cleaned: 0, waitingForOpenAI: true };

    await client.from("candidates").delete().eq("source_import_id", target.id);
    const { data: files, error: fileError } = await client.from("bulk_import_files").select("id, object_path, text_path").eq("import_id", target.id).limit(500);
    if (fileError) throw fileError;
    const paths = (files ?? []).flatMap((file) => [file.object_path, file.text_path]).filter((value): value is string => Boolean(value));
    if (paths.length) {
      const removal = await client.storage.from(bucket).remove(paths);
      if (removal.error) throw removal.error;
    }
    if (files?.length) {
      await client.from("bulk_import_files").delete().in("id", files.map((file) => file.id));
      return { cleaned: 0, removedFiles: files.length };
    }
    for (const batch of batches ?? []) {
      for (const fileId of [batch.openai_input_file_id, batch.openai_output_file_id].filter(Boolean)) {
        try { await openAI(`/files/${fileId}`, { method: "DELETE" }); } catch { /* OpenAI files expire independently; local cleanup must continue. */ }
      }
    }
    await client.from("bulk_openai_batches").delete().eq("import_id", target.id);
    await client.from("bulk_imports").update({ status: "deleted", deleted_at: new Date().toISOString(), deletion_error: null }).eq("id", target.id);
    return { cleaned: 1 };
  } catch (cause) {
    await client.from("bulk_imports").update({ deletion_error: cause instanceof Error ? cause.message.slice(0, 1000) : "Cleanup failed" }).eq("id", target.id);
    throw cause;
  }
}
