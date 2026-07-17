import { useEffect, useMemo, useState } from "react";
import { Check, FileUp, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import type { JobPosting } from "../shared/jobPosting";
import {
  createBulkImport,
  fetchBulkImports,
  markBulkUploadsComplete,
  signBulkUploads,
  type BulkImportRecord
} from "./lib/api";

type UploadItem = { file: File; state: "pending" | "uploading" | "done" | "error"; error?: string };

export function BulkImportPanel({ jobs }: { jobs: JobPosting[] }) {
  const [jobId, setJobId] = useState("");
  const [items, setItems] = useState<UploadItem[]>([]);
  const [imports, setImports] = useState<BulkImportRecord[]>([]);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const validJobs = useMemo(() => jobs.filter((job) => job.status === "open"), [jobs]);

  const refresh = async () => {
    try { setImports((await fetchBulkImports()).imports); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not load imports."); }
  };
  useEffect(() => { void refresh(); }, []);

  const chooseFiles = (files: FileList | null) => {
    if (!files) return;
    const selected = Array.from(files).filter((file) => file.name.toLowerCase().endsWith(".pdf") && file.size <= 8 * 1024 * 1024);
    setItems(selected.map((file) => ({ file, state: "pending" })));
    setMessage(selected.length === files.length ? "" : "Non-PDF or files over 8 MB were excluded.");
  };

  const start = async () => {
    if (!jobId || !items.length) return;
    setWorking(true);
    setMessage("Creating import and signing uploads…");
    try {
      const { import: created } = await createBulkImport(jobId);
      const completed: string[] = [];
      for (let offset = 0; offset < items.length; offset += 100) {
        const group = items.slice(offset, offset + 100);
        const { uploads } = await signBulkUploads(created.id, group.map((item) => item.file));
        for (let index = 0; index < group.length; index += 4) {
          const wave = group.slice(index, index + 4);
          await Promise.all(wave.map(async (item, waveIndex) => {
            const absoluteIndex = offset + index + waveIndex;
            const upload = uploads[index + waveIndex];
            if (!upload) return;
            setItems((current) => current.map((value, i) => i === absoluteIndex ? { ...value, state: "uploading" } : value));
            try {
              const form = new FormData();
              form.append("file", item.file);
              form.append("cacheControl", "3600");
              const response = await fetch(upload.signedUrl, { method: "PUT", body: form });
              if (!response.ok) throw new Error(`Upload failed (${response.status})`);
              completed.push(upload.id);
              setItems((current) => current.map((value, i) => i === absoluteIndex ? { ...value, state: "done" } : value));
            } catch (error) {
              setItems((current) => current.map((value, i) => i === absoluteIndex ? { ...value, state: "error", error: error instanceof Error ? error.message : "Upload failed" } : value));
            }
          }));
        }
        if (completed.length) await markBulkUploadsComplete(created.id, completed.splice(0));
      }
      setMessage("Upload complete. The production workers can now process the queued resumes.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Bulk import failed.");
    } finally { setWorking(false); }
  };

  const done = items.filter((item) => item.state === "done").length;
  return <div className="bulk-import-workspace">
    <div className="admin-section ds-panel__section">
      <div className="section-heading ds-section-heading"><div><span className="eyebrow ds-eyebrow">Durable ingestion</span><h3>Upload PDF resumes</h3></div><FileUp size={20} /></div>
      <div className="job-admin-grid">
        <div className="job-form">
          <label className="field ds-field"><span className="ds-field__label">Target job posting</span><select className="ds-field__control" value={jobId} onChange={(event) => setJobId(event.target.value)}><option value="">Select an open job</option>{validJobs.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}</select></label>
          <label className="bulk-file-picker"><input type="file" accept="application/pdf,.pdf" multiple {...({ webkitdirectory: "" } as object)} onChange={(event) => chooseFiles(event.target.files)} /><FileUp size={24} /><strong>Select a folder of PDFs</strong><span>Files upload directly to private Supabase Storage, four at a time.</span></label>
          <button className="save-action ds-button ds-button--primary" type="button" disabled={working || !jobId || !items.length} onClick={start}>{working ? <Loader2 className="spin" size={16} /> : <FileUp size={16} />}<span>Start {items.length.toLocaleString()}-file import</span></button>
          {message && <p className="bulk-message">{message}</p>}
        </div>
        <div className="bulk-selection"><strong>{items.length.toLocaleString()} selected</strong><span>{done.toLocaleString()} uploaded</span><div className="bulk-progress"><i style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} /></div><div className="bulk-file-list">{items.slice(0, 12).map((item, index) => <div key={`${item.file.name}-${index}`}><span>{item.file.name}</span>{item.state === "done" ? <Check size={14} /> : item.state === "error" ? <TriangleAlert size={14} /> : item.state === "uploading" ? <Loader2 className="spin" size={14} /> : null}</div>)}</div></div>
      </div>
    </div>
    <div className="admin-section ds-panel__section"><div className="section-heading ds-section-heading"><div><span className="eyebrow ds-eyebrow">Import history</span><h3>Recent runs</h3></div><button className="secondary-action ds-button" onClick={refresh}><RefreshCw size={16} /><span>Refresh</span></button></div><div className="job-list">{imports.map((item) => <div className="job-row ds-list-row" key={item.id}><div><strong>{item.job_postings?.title || "Bulk import"}</strong><span>{item.completed_files.toLocaleString()} complete · {item.failed_files.toLocaleString()} failed · {item.uploaded_files.toLocaleString()} uploaded</span></div><em className="ds-pill">{item.status}</em></div>)}</div></div>
  </div>;
}
