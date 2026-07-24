import { Activity, Bot, Check, Clock3, FileStack, Gauge, RefreshCw, TriangleAlert } from "lucide-react";
import { PipelineThroughputChart } from "./PipelineThroughputChart";
import { useBulkPipeline } from "./useBulkPipeline";

const formatDuration = (milliseconds: number) => milliseconds ? `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)}s` : "—";
const formatTokens = (tokens: number) => tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : tokens.toLocaleString();

export function BulkPipelineDashboard() {
  const { snapshot, error, loading, refresh } = useBulkPipeline();
  if (loading && !snapshot) return <div className="pipeline-state"><Activity className="spin" size={20} /><span>Connecting to the pipeline…</span></div>;
  if (!snapshot) return <div className="pipeline-state is-error"><TriangleAlert size={20} /><span>{error || "Pipeline status is unavailable."}</span><button className="secondary-action ds-button" onClick={() => void refresh()}>Retry</button></div>;
  const tokenPercent = Math.min(100, (snapshot.openai.queuedTokens / snapshot.settings.maxBatchEnqueuedTokens) * 100);
  const stages = [
    { key: "parse" as const, label: "PDF parsing", desired: snapshot.settings.parseEnabled ? snapshot.settings.parseWorkers : 0, backlog: snapshot.backlog.parse },
    { key: "submit" as const, label: "Batch submission", desired: snapshot.settings.submitEnabled ? snapshot.settings.submitWorkers : 0, backlog: snapshot.backlog.submit },
    { key: "poll" as const, label: "OpenAI polling", desired: snapshot.settings.pollEnabled ? snapshot.settings.pollWorkers : 0, backlog: snapshot.backlog.poll },
    { key: "finalize" as const, label: "Finalization", desired: snapshot.settings.finalizeEnabled ? snapshot.settings.finalizeWorkers : 0, backlog: snapshot.backlog.finalize }
  ];
  return <div className="pipeline-dashboard">
    <div className="pipeline-toolbar">
      <div><span className={`ds-pill ${snapshot.applied ? "is-success" : "is-warning"}`}><span className="ds-pill__icon" aria-hidden="true">{snapshot.applied ? <Check /> : <Clock3 />}</span><span>{snapshot.applied ? "Configuration applied" : "Applying next dispatch"}</span></span><small>Version {snapshot.settings.version} · refreshed {new Date(snapshot.generatedAt).toLocaleTimeString()}</small></div>
      <button className="secondary-action ds-button" type="button" onClick={() => void refresh()}><RefreshCw size={15} /><span>Refresh</span></button>
    </div>

    <div className="pipeline-kpis">
      <article><FileStack size={18} /><span>Parsing queues</span><strong>{snapshot.queues.parsing.toLocaleString()}</strong><small>{snapshot.backlog.parse.toLocaleString()} PDFs waiting or active</small></article>
      <article><Bot size={18} /><span>OpenAI batches</span><strong>{snapshot.openai.activeBatches.toLocaleString()}</strong><small>{snapshot.openai.activeQueues.toLocaleString()} folder queues represented</small></article>
      <article><Gauge size={18} /><span>Queued tokens</span><strong>{formatTokens(snapshot.openai.queuedTokens)}</strong><small>{tokenPercent.toFixed(1)}% of configured ceiling</small></article>
      <article><TriangleAlert size={18} /><span>Failed resumes</span><strong>{snapshot.backlog.failed.toLocaleString()}</strong><small>{snapshot.openai.requestsFailed.toLocaleString()} OpenAI requests failed</small></article>
    </div>

    <div className="pipeline-dashboard__grid">
      <section className="pipeline-card pipeline-throughput-card">
        <div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Last 30 minutes</span><h3>Stage throughput</h3></div><Activity size={18} /></div>
        <PipelineThroughputChart points={snapshot.history} />
      </section>
      <section className="pipeline-card">
        <div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Capacity</span><h3>OpenAI token queue</h3></div><Bot size={18} /></div>
        <div className="pipeline-token-meter"><div><i style={{ width: `${tokenPercent}%` }} /></div><strong>{formatTokens(snapshot.openai.queuedTokens)} / {formatTokens(snapshot.settings.maxBatchEnqueuedTokens)}</strong><span>{snapshot.openai.requestsCompleted.toLocaleString()} requests completed in the latest 1,000 batches</span></div>
        <div className="pipeline-batch-states">{Object.entries(snapshot.openai.byStatus).filter(([, count]) => count > 0).slice(0, 8).map(([status, count]) => <span key={status}><i />{status.replaceAll("_", " ")}<strong>{count.toLocaleString()}</strong></span>)}</div>
      </section>
    </div>

    <section className="pipeline-card">
      <div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Live execution</span><h3>Worker stages</h3></div><Clock3 size={18} /></div>
      <div className="pipeline-stage-table">{stages.map((stage) => {
        const metrics = snapshot.stages[stage.key];
        const stageState = metrics.activeWorkers === 0 ? "idle" : metrics.configVersion >= snapshot.settings.version ? "current" : "draining";
        return <article key={stage.key}><div><strong>{stage.label}</strong><span>{stage.backlog.toLocaleString()} waiting</span></div><div><strong>{metrics.activeWorkers}/{stage.desired}</strong><span>active / desired</span></div><div><strong>{formatDuration(metrics.averageDurationMs)}</strong><span>average run</span></div><div><strong>{metrics.failedRuns.toLocaleString()}</strong><span>failed runs / hour</span></div><em className={`ds-pill is-${stageState}`}><span className="ds-pill__icon" aria-hidden="true">{stageState === "current" ? <Check /> : <Clock3 />}</span><span>{stageState}</span></em></article>;
      })}</div>
    </section>
    {error && <p className="pipeline-inline-error"><TriangleAlert size={14} />{error}</p>}
  </div>;
}
