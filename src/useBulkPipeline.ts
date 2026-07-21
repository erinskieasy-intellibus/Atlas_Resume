import { useCallback, useEffect, useState } from "react";
import { fetchBulkPipeline, type BulkPipelineSnapshot } from "./lib/api";

export function useBulkPipeline(refreshMs = 5000) {
  const [snapshot, setSnapshot] = useState<BulkPipelineSnapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setSnapshot(await fetchBulkPipeline());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load pipeline status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, refreshMs);
    return () => window.clearInterval(timer);
  }, [refresh, refreshMs]);

  return { snapshot, error, loading, refresh };
}
