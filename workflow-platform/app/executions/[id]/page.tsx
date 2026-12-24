"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { api, duration } from "@/components/api";
import { RunDetails } from "@/components/RunResult";
import type { Execution } from "@/lib/types";

export default function ExecutionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [ex, setEx] = useState<Execution | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api<Execution>(`/api/executions/${id}`).then(setEx).catch((e) => setError(e.message));
    load();
    const t = setInterval(() => ex?.status === "running" && load(), 2000);
    return () => clearInterval(t);
  }, [id, ex?.status]);

  if (error) return <div className="page"><div className="alert error">{error}</div></div>;
  if (!ex) return <div className="page muted">Loading…</div>;
  return (
    <div className="page">
      <div className="page-head">
        <Link href="/executions">← Executions</Link>
        <h1>{ex.workflowName ?? "Execution"}</h1>
        <span className={`badge ${ex.status}`}>{ex.status}</span>
        <div className="spacer" />
        <span className="muted">{new Date(ex.startedAt).toLocaleString()} · {ex.trigger} · {duration(ex.startedAt, ex.finishedAt)}</span>
        <Link className="btn" href={`/workflows/${ex.workflowId}`}>Open workflow</Link>
      </div>
      {ex.error && <div className="alert error" style={{ marginBottom: 12 }}>{ex.error}</div>}
      <div className="card">
        {ex.results.map((r, i) => (
          <details key={r.nodeId} className="result" open={r.status === "error" || i === ex.results.length - 1}>
            <summary>
              <span className={`badge ${r.status}`}>{r.status}</span>
              <b>{r.nodeName}</b>
              <span className="muted" style={{ fontSize: 12 }}>{r.nodeType}</span>
              <span className="spacer" style={{ flex: 1 }} />
              {r.durationMs !== undefined && <span className="muted" style={{ fontSize: 12 }}>{r.durationMs} ms</span>}
            </summary>
            {r.status !== "skipped" && <RunDetails r={r} />}
          </details>
        ))}
        {ex.results.length === 0 && <div className="empty">No nodes ran.</div>}
      </div>
    </div>
  );
}
