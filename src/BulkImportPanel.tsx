import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, FileUp, FolderPlus, Loader2, Pause, Play, RefreshCw, Trash2, TriangleAlert, X } from "lucide-react";
import type { JobPosting } from "../shared/jobPosting";
import {
  controlBulkImport,
  controlBulkImportFile,
  controlBulkImportQueue,
  createBulkImport,
  fetchBulkImportDetail,
  fetchBulkImports,
  finishBulkUpload,
  markBulkUploadsComplete,
  signBulkUploads,
  type BulkImportFileRecord,
  type BulkImportQueueRecord,
  type BulkImportRecord,
  type BulkOpenAIBatchRecord
} from "./lib/api";

type UploadItem = { file: File; relativePath: string; key: string };
const fileKey = (file: File) => `${file.webkitRelativePath || file.name}|${file.size}|${file.lastModified}`;

export function BulkImportPanel({ jobs }: { jobs: JobPosting[] }) {
  const [jobId, setJobId] = useState("");
  const [items, setItems] = useState<UploadItem[]>([]);
  const [imports, setImports] = useState<BulkImportRecord[]>([]);
  const [working, setWorking] = useState(false);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [uploadFailures, setUploadFailures] = useState(0);
  const [message, setMessage] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailFiles, setDetailFiles] = useState<BulkImportFileRecord[]>([]);
  const [detailBatches, setDetailBatches] = useState<BulkOpenAIBatchRecord[]>([]);
  const [detailQueues, setDetailQueues] = useState<BulkImportQueueRecord[]>([]);
  const [detailQueueId, setDetailQueueId] = useState("");
  const [detailTotal, setDetailTotal] = useState(0);
  const [detailPage, setDetailPage] = useState(1);
  const [detailStatus, setDetailStatus] = useState("");
  const [activeUploadImportId, setActiveUploadImportId] = useState<string | null>(null);
  const cancelUploadRef = useRef(false);
  const uploadControllersRef = useRef(new Set<AbortController>());
  const validJobs = useMemo(() => jobs.filter((job) => job.status === "open"), [jobs]);
  const folderCount = useMemo(() => new Set(items.map((item) => item.relativePath.split("/")[0] || "Selected files")).size, [items]);

  const refresh = async () => {
    try { setImports((await fetchBulkImports()).imports); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not load imports."); }
  };
  const refreshDetail = async (importId = expandedId, page = detailPage, status = detailStatus) => {
    if (!importId) return;
    try {
      const result = await fetchBulkImportDetail(importId, page, status, detailQueueId);
      setDetailFiles(result.files); setDetailBatches(result.batches); setDetailQueues(result.queues); setDetailTotal(result.total); setDetailPage(result.page);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not load import documents."); }
  };
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (!expandedId) return;
    void refreshDetail(expandedId, 1, detailStatus);
    const timer = window.setInterval(() => { void refresh(); void refreshDetail(expandedId, detailPage, detailStatus); }, 5000);
    return () => window.clearInterval(timer);
  }, [expandedId, detailStatus, detailPage, detailQueueId]);

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const incoming = Array.from(files);
    let rejected = 0;
    setItems((current) => {
      const known = new Set(current.map((item) => item.key));
      const additions: UploadItem[] = [];
      for (const file of incoming) {
        if (!file.name.toLowerCase().endsWith(".pdf") || file.size > 8 * 1024 * 1024) { rejected += 1; continue; }
        const key = fileKey(file);
        if (known.has(key)) continue;
        known.add(key);
        additions.push({ file, relativePath: file.webkitRelativePath || file.name, key });
      }
      return [...current, ...additions];
    });
    setMessage(rejected ? `${rejected.toLocaleString()} non-PDF or over-8 MB files were excluded.` : "Folders added. Add more folders or start the import.");
  };

  const start = async () => {
    if (!jobId || !items.length) return;
    setWorking(true); setUploadedCount(0); setUploadFailures(0); setMessage("Creating import and signing uploads…");
    cancelUploadRef.current = false;
    try {
      const { import: created } = await createBulkImport(jobId);
      setActiveUploadImportId(created.id); setExpandedId(created.id); await refresh();
      for (let offset = 0; offset < items.length; offset += 100) {
        if (cancelUploadRef.current) break;
        const group = items.slice(offset, offset + 100);
        const { uploads } = await signBulkUploads(created.id, group.map((item) => ({ file: item.file, relativePath: item.relativePath })));
        const completed: string[] = [];
        for (let index = 0; index < group.length; index += 4) {
          const wave = group.slice(index, index + 4);
          await Promise.all(wave.map(async (item, waveIndex) => {
            const upload = uploads[index + waveIndex];
            if (!upload) return;
            const controller = new AbortController(); uploadControllersRef.current.add(controller);
            try {
              const form = new FormData(); form.append("file", item.file); form.append("cacheControl", "3600");
              const response = await fetch(upload.signedUrl, { method: "PUT", body: form, signal: controller.signal });
              if (!response.ok) throw new Error(`Upload failed (${response.status})`);
              completed.push(upload.id); setUploadedCount((count) => count + 1);
            } catch { setUploadFailures((count) => count + 1); }
            finally { uploadControllersRef.current.delete(controller); }
          }));
          if (cancelUploadRef.current) break;
        }
        if (completed.length) await markBulkUploadsComplete(created.id, completed);
      }
      if (cancelUploadRef.current) setMessage("Upload stopped. Background deletion is cleaning up completed transfers.");
      else { await finishBulkUpload(created.id); setMessage("Upload complete. Background processing is running."); setItems([]); }
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Bulk import failed."); }
    finally { uploadControllersRef.current.clear(); setActiveUploadImportId(null); setWorking(false); }
  };

  const importAction = async (item: BulkImportRecord, action: "pause_import" | "resume_import" | "delete_import") => {
    if (action === "delete_import" && !window.confirm(`Delete this import and all ${item.total_files.toLocaleString()} associated resumes, candidates, embeddings, and stored files? This cannot be undone.`)) return;
    try {
      if (action === "delete_import" && activeUploadImportId === item.id) { cancelUploadRef.current = true; uploadControllersRef.current.forEach((controller) => controller.abort()); }
      await controlBulkImport(action, item.id); setMessage(action === "delete_import" ? "Deletion queued. OpenAI cancellation and storage cleanup will continue in the background." : "Import updated."); await refresh();
    }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not update import."); }
  };
  const fileAction = async (file: BulkImportFileRecord, action: "pause_file" | "resume_file" | "delete_file") => {
    if (!expandedId) return;
    if (action === "delete_file" && !window.confirm(`Delete ${file.original_name} and any candidate created from it?`)) return;
    try { await controlBulkImportFile(action, expandedId, file.id); await refreshDetail(); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not update document."); }
  };
  const queueAction = async (queue: BulkImportQueueRecord, action: "pause_queue" | "resume_queue" | "retry_queue" | "delete_queue") => {
    if (!expandedId) return;
    if (action === "delete_queue" && !window.confirm(`Delete queue ${queue.relative_path} and all ${queue.total_files.toLocaleString()} associated candidates, database records, OpenAI files, and stored PDFs? Local source files are preserved.`)) return;
    try { await controlBulkImportQueue(action, expandedId, queue.id); await refreshDetail(); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not update queue."); }
  };

  return <div className="bulk-import-workspace">
    <div className="admin-section ds-panel__section">
      <div className="section-heading ds-section-heading"><div><span className="eyebrow ds-eyebrow">Durable ingestion</span><h3>Upload PDF resume folders</h3></div><FileUp size={20} /></div>
      <div className="job-admin-grid"><div className="job-form">
        <label className="field ds-field"><span className="ds-field__label">Target job posting</span><select className="ds-field__control" value={jobId} onChange={(event) => setJobId(event.target.value)}><option value="">Select an open job</option>{validJobs.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}</select></label>
        <label className="bulk-file-picker"><input type="file" accept="application/pdf,.pdf" multiple {...({ webkitdirectory: "" } as object)} onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ""; }} /><FolderPlus size={24} /><strong>{items.length ? "Add another folder" : "Select a folder of PDFs"}</strong><span>Each selection is added to the same upload cart.</span></label>
        <div className="job-form-actions"><button className="save-action ds-button ds-button--primary" type="button" disabled={working || !jobId || !items.length} onClick={start}>{working ? <Loader2 className="spin" size={16} /> : <FileUp size={16} />}<span>Start {items.length.toLocaleString()}-file import</span></button>{items.length > 0 && <button className="secondary-action ds-button" disabled={working} onClick={() => setItems([])}><X size={16} /><span>Clear</span></button>}</div>
        {message && <p className="bulk-message">{message}</p>}
      </div><div className="bulk-selection"><strong>{items.length.toLocaleString()} files from {folderCount.toLocaleString()} folders</strong><span>{uploadedCount.toLocaleString()} uploaded · {uploadFailures.toLocaleString()} failed</span><div className="bulk-progress"><i style={{ width: `${items.length ? (uploadedCount / items.length) * 100 : 0}%` }} /></div><div className="bulk-file-list">{items.slice(0, 12).map((item) => <div key={item.key}><span>{item.relativePath}</span></div>)}</div>{items.length > 12 && <span>and {(items.length - 12).toLocaleString()} more…</span>}</div></div>
    </div>

    <div className="admin-section ds-panel__section"><div className="section-heading ds-section-heading"><div><span className="eyebrow ds-eyebrow">Import history</span><h3>Recent runs</h3></div><button className="secondary-action ds-button" onClick={refresh}><RefreshCw size={16} /><span>Refresh</span></button></div>
      <div className="job-list">{imports.filter((item) => item.status !== "deleted").map((item) => <div className="bulk-import-row" key={item.id}><div className="job-row ds-list-row"><button className="bulk-import-expand" onClick={() => { setExpandedId((id) => id === item.id ? null : item.id); setDetailQueueId(""); setDetailPage(1); }}><ChevronDown size={16} /><div><strong>{item.job_postings?.title || "Bulk import"}</strong><span>{item.completed_files.toLocaleString()} complete · {item.failed_files.toLocaleString()} failed · {item.uploaded_files.toLocaleString()} uploaded</span></div></button><div className="bulk-row-actions"><em className="ds-pill">{item.status}</em>{item.status === "paused" ? <button className="secondary-action ds-button" onClick={() => importAction(item, "resume_import")}><Play size={14} /><span>Resume</span></button> : !["complete", "deleting"].includes(item.status) && <button className="secondary-action ds-button" onClick={() => importAction(item, "pause_import")}><Pause size={14} /><span>Pause</span></button>}<button className="secondary-action ds-button bulk-delete" disabled={item.status === "deleting"} onClick={() => importAction(item, "delete_import")}><Trash2 size={14} /><span>Delete</span></button></div></div>
        {expandedId === item.id && <div className="bulk-import-detail">
          <div className="bulk-queue-toolbar"><strong>{detailQueues.length.toLocaleString()} folder queues</strong><select value={detailQueueId} onChange={(event) => { setDetailQueueId(event.target.value); setDetailPage(1); }}><option value="">All queues</option>{detailQueues.map((queue) => <option key={queue.id} value={queue.id}>{queue.relative_path}</option>)}</select></div>
          <div className="bulk-queue-list">{detailQueues.map((queue) => <div className={`bulk-queue-row${detailQueueId === queue.id ? " is-selected" : ""}`} key={queue.id}><button className="bulk-queue-summary" onClick={() => { setDetailQueueId((id) => id === queue.id ? "" : queue.id); setDetailPage(1); }}><strong>{queue.relative_path}</strong><span>{queue.uploaded_files.toLocaleString()}/{queue.total_files.toLocaleString()} uploaded · {queue.parsed_files.toLocaleString()} parsed · {queue.completed_files.toLocaleString()} complete · {queue.failed_files.toLocaleString()} failed</span><div className="bulk-progress"><i style={{ width: `${queue.total_files ? ((queue.completed_files + queue.failed_files) / queue.total_files) * 100 : 0}%` }} /></div></button><em className="ds-pill">{queue.status}</em><div className="bulk-document-actions">{queue.status === "paused" ? <button title="Resume queue" onClick={() => queueAction(queue, "resume_queue")}><Play size={14} /></button> : !["complete", "deleting"].includes(queue.status) && <button title="Pause queue" onClick={() => queueAction(queue, "pause_queue")}><Pause size={14} /></button>}{queue.failed_files > 0 && <button title="Retry failed resumes" onClick={() => queueAction(queue, "retry_queue")}><RefreshCw size={14} /></button>}<button title="Delete queue" disabled={queue.status === "deleting"} onClick={() => queueAction(queue, "delete_queue")}><Trash2 size={14} /></button></div></div>)}</div>
          <div className="bulk-batch-list">{detailBatches.map((batch) => <div key={batch.id}><strong>OpenAI batch {batch.openai_batch_id?.slice(-8) || "preparing"}</strong><span>{batch.request_completed.toLocaleString()} / {batch.request_count.toLocaleString()} completed · {batch.request_failed.toLocaleString()} failed · {batch.status}</span><div className="bulk-progress"><i style={{ width: `${batch.request_count ? ((batch.request_completed + batch.request_failed) / batch.request_count) * 100 : 0}%` }} /></div></div>)}</div>
          <div className="bulk-detail-toolbar"><label className="field ds-field"><span className="ds-field__label">Document status</span><select className="ds-field__control" value={detailStatus} onChange={(event) => { setDetailStatus(event.target.value); setDetailPage(1); }}><option value="">All statuses</option>{["uploaded", "parsing", "parsed", "batch_submitted", "extracted", "finalizing", "paused", "complete", "failed"].map((status) => <option key={status}>{status}</option>)}</select></label><span>{detailTotal.toLocaleString()} documents</span></div>
          <div className="bulk-document-table">{detailFiles.map((file) => <div className="bulk-document-row" key={file.id}><div><strong>{file.original_name}</strong><span>{file.relative_path || file.original_name}</span>{file.error_message && <small><TriangleAlert size={12} />{file.error_message}</small>}</div><span>{file.phase || "queued"}</span><em className="ds-pill">{file.pause_requested ? "pausing" : file.status}</em><div className="bulk-document-actions">{file.status === "paused" || file.pause_requested ? <button title="Resume document" onClick={() => fileAction(file, "resume_file")}><Play size={14} /></button> : !["batch_submitted", "complete", "failed", "cancelled"].includes(file.status) && <button title="Pause document" onClick={() => fileAction(file, "pause_file")}><Pause size={14} /></button>}<button title="Delete document" disabled={file.status === "batch_submitted"} onClick={() => fileAction(file, "delete_file")}><Trash2 size={14} /></button></div></div>)}</div>
          <div className="bulk-pagination"><button disabled={detailPage <= 1} onClick={() => setDetailPage((page) => page - 1)}><ChevronLeft size={16} /></button><span>Page {detailPage} of {Math.max(1, Math.ceil(detailTotal / 50))}</span><button disabled={detailPage * 50 >= detailTotal} onClick={() => setDetailPage((page) => page + 1)}><ChevronRight size={16} /></button></div>
        </div>}
      </div>)}</div>
    </div>
  </div>;
}
