import { Check, Database, Download, FileText, Loader2, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchResumeUrl, fetchSystemView, type SystemView, type SystemViewResponse } from "./lib/api";

interface SystemWorkspaceProps {
  view: SystemView;
}

const formatBytes = (bytes: number | null) => {
  if (!bytes) return "—";
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${Math.ceil(bytes / 1024).toLocaleString()} KB`;
};

export function SystemWorkspace({ view }: SystemWorkspaceProps) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SystemViewResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [resumeBusyId, setResumeBusyId] = useState("");

  const load = useCallback(async (targetPage: number) => {
    setLoading(true);
    setError("");
    try {
      setData(await fetchSystemView(view, targetPage));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "System data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [view]);

  useEffect(() => {
    setPage(1);
    void load(1);
  }, [load]);

  const openResume = async (candidateId: string, download: boolean) => {
    setResumeBusyId(candidateId);
    try {
      const result = await fetchResumeUrl(candidateId, download);
      window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The resume could not be opened.");
    } finally {
      setResumeBusyId("");
    }
  };

  if (loading && !data) return <div className="system-state"><Loader2 className="spin" /><span>Loading system data…</span></div>;

  return (
    <section className="system-workspace" aria-live="polite">
      <header className="system-workspace__header">
        <div>
          <span className="eyebrow ds-eyebrow">System</span>
          <h2>{view === "resume-files" ? "Resume Files" : view === "vector-store" ? "Vector Store" : "API Health"}</h2>
        </div>
        <button className="ds-button" type="button" onClick={() => void load(page)} disabled={loading}>
          {loading ? <Loader2 className="spin" /> : <RefreshCw />}
          <span>Refresh</span>
        </button>
      </header>

      {error && <p className="system-error" role="alert"><TriangleAlert />{error}</p>}

      {view === "resume-files" && data?.view === "resume-files" && (
        <>
          <div className="system-table">
            {data.files.map((file) => (
              <article className="system-file-row" key={file.id}>
                <span className="system-row-icon"><FileText /></span>
                <div><strong>{file.resume_file_name || "Unnamed resume"}</strong><span>{file.full_name || "Unknown candidate"} · {file.job_postings?.title || "No job"} · {formatBytes(file.resume_size)}</span></div>
                <time>{new Date(file.created_at).toLocaleDateString()}</time>
                <button className="ds-button" type="button" disabled={resumeBusyId === file.id} onClick={() => void openResume(file.id, false)}>Open</button>
                <button className="ds-button" type="button" disabled={resumeBusyId === file.id} onClick={() => void openResume(file.id, true)} aria-label={`Download ${file.resume_file_name || "resume"}`}><Download /></button>
              </article>
            ))}
            {!data.files.length && <div className="system-state"><FileText /><span>No stored resumes found.</span></div>}
          </div>
          <footer className="system-pagination">
            <span>{data.total.toLocaleString()} stored resumes</span>
            <div>
              <button className="ds-button" type="button" disabled={page <= 1 || loading} onClick={() => { const next = page - 1; setPage(next); void load(next); }}>Previous</button>
              <span>Page {page}</span>
              <button className="ds-button" type="button" disabled={page * data.pageSize >= data.total || loading} onClick={() => { const next = page + 1; setPage(next); void load(next); }}>Next</button>
            </div>
          </footer>
        </>
      )}

      {view === "vector-store" && data?.view === "vector-store" && (
        <div className="system-metric-grid">
          <article><Database /><span>Candidate vectors</span><strong>{data.vectors.embedded.toLocaleString()}</strong><small>{data.vectors.candidates.toLocaleString()} candidate records</small></article>
          <article><Check /><span>Coverage</span><strong>{data.vectors.candidates ? `${((data.vectors.embedded / data.vectors.candidates) * 100).toFixed(1)}%` : "100%"}</strong><small>{data.vectors.missing.toLocaleString()} missing embeddings</small></article>
          <article><Loader2 /><span>Finalization</span><strong>{data.vectors.pending.toLocaleString()}</strong><small>{data.vectors.failed.toLocaleString()} failed</small></article>
          <article><ShieldCheck /><span>Configuration</span><strong>{data.vectors.dimensions.toLocaleString()}d</strong><small>{data.vectors.model}</small></article>
        </div>
      )}

      {view === "api-health" && data?.view === "api-health" && (
        <div className="system-health">
          <div className={`system-health__summary ${data.health.ok ? "is-healthy" : "is-unhealthy"}`}>
            {data.health.ok ? <Check /> : <TriangleAlert />}
            <div><strong>{data.health.ok ? "All systems operational" : "System attention required"}</strong><span>{data.health.runtime} · {data.health.latencyMs} ms diagnostic latency</span></div>
          </div>
          {data.health.checks.map((check) => (
            <article key={check.name}><span className={`ds-pill ${check.ok ? "is-success" : "is-warning"}`}><span className="ds-pill__icon">{check.ok ? <Check /> : <TriangleAlert />}</span><span>{check.ok ? "Healthy" : "Attention"}</span></span><div><strong>{check.name}</strong><span>{check.detail}</span></div></article>
          ))}
        </div>
      )}
    </section>
  );
}
