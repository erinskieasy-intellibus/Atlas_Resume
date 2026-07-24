import { Bot, Check, CirclePower, Clock3, FileStack, Loader2, OctagonX, RefreshCw, Save, Sparkles, UploadCloud } from "lucide-react";
import { useEffect, useState } from "react";
import { PipelineNumberControl } from "./PipelineNumberControl";
import { updateBulkPipelineSettings, type BulkPipelineSettings } from "./lib/api";
import { useBulkPipeline } from "./useBulkPipeline";

export function BulkPipelineControls() {
  const { snapshot, error, loading, refresh } = useBulkPipeline();
  const [draft, setDraft] = useState<BulkPipelineSettings | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [changingMode, setChangingMode] = useState(false);

  useEffect(() => {
    if (snapshot?.settings && !dirty) setDraft(snapshot.settings);
  }, [dirty, snapshot?.settings]);

  const change = <K extends keyof BulkPipelineSettings>(key: K, value: BulkPipelineSettings[K]) => {
    setDraft((current) => current ? { ...current, [key]: value } : current);
    setDirty(true);
    setMessage("");
  };
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const result = await updateBulkPipelineSettings(draft);
      setDraft(result.settings);
      setDirty(false);
      setMessage(`Version ${result.settings.version} saved. New workers will use it on the next dispatch.`);
      await refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not save pipeline settings.");
    } finally {
      setSaving(false);
    }
  };
  const setEngineMode = async (mode: BulkPipelineSettings["engineMode"]) => {
    const prompt = mode === "running" ? "Start the bulk engine and allow new CLI imports?" : mode === "draining" ? "Stop accepting new imports and finish all registered work before switching off?" : "Stop new worker dispatch immediately? Existing OpenAI batches will remain resumable.";
    if (!window.confirm(prompt)) return;
    setChangingMode(true);
    setMessage("");
    try {
      const result = await updateBulkPipelineSettings({ engineMode: mode });
      setDraft((current) => current ? { ...current, ...result.settings } : result.settings);
      setDirty(false);
      setMessage(mode === "running" ? "Bulk engine started." : mode === "draining" ? "Drain requested. The engine will switch off when registered work reaches zero." : "Bulk engine stopped. No new workers will be dispatched.");
      await refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not change the bulk engine mode.");
    } finally {
      setChangingMode(false);
    }
  };
  if ((loading && !draft) || !draft) return <div className="pipeline-state"><Loader2 className="spin" size={20} /><span>{error || "Loading worker controls…"}</span></div>;

  const stageToggle = (label: string, key: "parseEnabled" | "submitEnabled" | "pollEnabled" | "finalizeEnabled") => <label className="pipeline-stage-toggle"><span><strong>{label}</strong><small>{draft[key] ? "Accepting new work" : "Draining current work"}</small></span><span className="ds-toggle"><input type="checkbox" checked={draft[key]} onChange={(event) => change(key, event.target.checked)} /><span className="ds-toggle__track" /></span></label>;

  return <div className="pipeline-controls">
    <section className={`pipeline-engine-card is-${snapshot?.engineState || draft.engineMode}`}>
      <div className="pipeline-engine-card__copy"><span className="eyebrow ds-eyebrow">Master control</span><h3>Bulk Import Engine</h3><p>Current state: <strong>{(snapshot?.engineState || draft.engineMode).replace(/^./, (letter) => letter.toUpperCase())}</strong>. Browser uploads and anonymous job links are independent and remain available while this engine is off.</p></div>
      <div className="pipeline-engine-actions">
        <button className="ds-button ds-button--primary" disabled={changingMode || draft.engineMode === "running"} onClick={() => void setEngineMode("running")}><CirclePower size={15} />Start engine</button>
        <button className="ds-button secondary-action" disabled={changingMode || draft.engineMode !== "running"} onClick={() => void setEngineMode("draining")}><Check size={15} />Drain &amp; stop</button>
        <button className="ds-button pipeline-stop-action" disabled={changingMode || draft.engineMode === "off"} onClick={() => void setEngineMode("off")}><OctagonX size={15} />Stop now</button>
      </div>
    </section>
    <div className="pipeline-toolbar">
      <div><span className={`ds-pill ${snapshot?.applied ? "is-success" : "is-warning"}`}><span className="ds-pill__icon" aria-hidden="true">{snapshot?.applied ? <Check /> : <Clock3 />}</span><span>{snapshot?.applied ? `Version ${draft.version} applied` : `Version ${draft.version} awaiting dispatch`}</span></span><small>Stopping a stage drains current claims safely; submitted OpenAI batches continue.</small></div>
      <div className="pipeline-control-actions"><button className="secondary-action ds-button" disabled={!dirty || saving} onClick={() => { if (snapshot) setDraft(snapshot.settings); setDirty(false); setMessage(""); }}><RefreshCw size={15} /><span>Reset</span></button><button className="save-action ds-button ds-button--primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? <Loader2 className="spin" size={15} /> : <Save size={15} />}<span>Save configuration</span></button></div>
    </div>

    <div className="pipeline-control-grid">
      <section className="pipeline-card"><div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Local CLI</span><h3>Upload intake</h3></div><UploadCloud size={18} /></div>
        <PipelineNumberControl label="Concurrent uploads" hint="Set to zero to drain and pause the CLI" value={draft.uploadConcurrency} minimum={0} maximum={64} onChange={(value) => change("uploadConcurrency", value)} />
        <PipelineNumberControl label="Folder window" hint="Queues uploaded together" value={draft.uploadQueueWindow} minimum={1} maximum={32} onChange={(value) => change("uploadQueueWindow", value)} />
      </section>

      <section className="pipeline-card"><div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Extraction</span><h3>PDF parsing</h3></div><FileStack size={18} /></div>
        {stageToggle("Parsing enabled", "parseEnabled")}
        <PipelineNumberControl label="Parser workers" hint="Vercel invocations per dispatch" value={draft.parseWorkers} minimum={0} maximum={128} onChange={(value) => change("parseWorkers", value)} />
        <PipelineNumberControl label="Files per worker" hint="PDFs claimed by each invocation" value={draft.parseClaimLimit} minimum={1} maximum={32} onChange={(value) => change("parseClaimLimit", value)} />
        <PipelineNumberControl label="Active queue window" hint="Folder queues parsed concurrently" value={draft.parseQueueWindow} minimum={1} maximum={64} onChange={(value) => change("parseQueueWindow", value)} />
      </section>

      <section className="pipeline-card"><div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">OpenAI Batch API</span><h3>Submission and polling</h3></div><Bot size={18} /></div>
        {stageToggle("Batch submission enabled", "submitEnabled")}
        <PipelineNumberControl label="Submit workers" hint="Ready queues admitted per dispatch" value={draft.submitWorkers} minimum={0} maximum={64} onChange={(value) => change("submitWorkers", value)} />
        <PipelineNumberControl label="Active batch ceiling" hint="Maximum batches admitted at once" value={draft.maxActiveBatches} minimum={1} maximum={500} step={5} onChange={(value) => change("maxActiveBatches", value)} />
        <PipelineNumberControl label="Queued token ceiling" hint="Tier 4 supports up to 1B queued tokens" value={draft.maxBatchEnqueuedTokens} minimum={100_000} maximum={1_000_000_000} step={10_000_000} onChange={(value) => change("maxBatchEnqueuedTokens", value)} />
        {stageToggle("Batch polling enabled", "pollEnabled")}
        <PipelineNumberControl label="Poll workers" hint="Concurrent OpenAI status checks" value={draft.pollWorkers} minimum={0} maximum={40} onChange={(value) => change("pollWorkers", value)} />
        <PipelineNumberControl label="Batches per poller" hint="Leased batches per invocation" value={draft.pollClaimLimit} minimum={1} maximum={10} onChange={(value) => change("pollClaimLimit", value)} />
      </section>

      <section className="pipeline-card"><div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Candidate records</span><h3>Finalization</h3></div><Sparkles size={18} /></div>
        {stageToggle("Finalization enabled", "finalizeEnabled")}
        <PipelineNumberControl label="Finalizer workers" hint="Embedding and database invocations" value={draft.finalizeWorkers} minimum={0} maximum={64} onChange={(value) => change("finalizeWorkers", value)} />
        <PipelineNumberControl label="Candidates per worker" hint="Profiles claimed by each invocation" value={draft.finalizeClaimLimit} minimum={1} maximum={32} onChange={(value) => change("finalizeClaimLimit", value)} />
      </section>
    </div>
    {message && <p className="pipeline-save-message">{message}</p>}
    {error && <p className="pipeline-inline-error">{error}</p>}
  </div>;
}
