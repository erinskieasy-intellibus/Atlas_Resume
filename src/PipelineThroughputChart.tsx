import type { BulkPipelineHistoryPoint } from "./lib/api";

type Metric = "parsed" | "submitted" | "ingested" | "finalized";

const SERIES: Array<{ key: Metric; label: string }> = [
  { key: "parsed", label: "Parsed" },
  { key: "submitted", label: "Submitted" },
  { key: "ingested", label: "Ingested" },
  { key: "finalized", label: "Finalized" }
];

export function PipelineThroughputChart({ points }: { points: BulkPipelineHistoryPoint[] }) {
  const condensed = points.slice(-15);
  const maximum = Math.max(1, ...condensed.flatMap((point) => SERIES.map((series) => point[series.key])));
  return <div className="pipeline-chart" role="img" aria-label="Pipeline throughput over the last thirty minutes">
    <div className="pipeline-chart__legend">{SERIES.map((series) => <span key={series.key}><i data-series={series.key} />{series.label}</span>)}</div>
    <div className="pipeline-chart__plot">{condensed.map((point) => <div className="pipeline-chart__bucket" key={point.at} title={new Date(point.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}>
      {SERIES.map((series) => <i key={series.key} data-series={series.key} style={{ height: `${Math.max(2, (point[series.key] / maximum) * 100)}%` }} />)}
    </div>)}</div>
    <div className="pipeline-chart__axis"><span>{condensed[0] ? new Date(condensed[0].at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span><span>Now</span></div>
  </div>;
}
