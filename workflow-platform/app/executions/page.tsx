"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, duration, timeAgo } from "@/components/api";
import Icon from "@/components/Icon";
import type { Execution } from "@/lib/types";

type Filter = "all" | "success" | "error";

export default function ExecutionsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Execution[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("status");
    if (s === "error" || s === "success") setFilter(s);
    const load = () => api<Execution[]>("/api/executions").then(setRows);
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const shown = (rows ?? []).filter(
    (r) => (filter === "all" || r.status === filter) && (r.workflowName ?? "").toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Run history</h1>
          <div className="page-sub">Every time a workflow ran, what it did, and why it failed. Click a run to see each step.</div>
        </div>
        <div className="spacer" />
        <span className="muted row nw" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}><Icon name="activity" size={14} /> Live, refreshes every 5 s</span>
      </div>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div className="seg">
          {(["all", "success", "error"] as const).map((f) => (
            <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
              {f === "all" ? "All runs" : f === "success" ? "Succeeded" : "Failed"}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <div className="search" style={{ width: 260 }}>
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search by workflow" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="card">
        {rows === null ? <div className="empty">Loading…</div> : shown.length === 0 ? (
          <div className="empty">
            <div className="empty-icon"><Icon name="history" size={22} /></div>
            <h3>{rows.length ? "Nothing matches" : "No runs yet"}</h3>
            {rows.length ? "Try another filter." : "Open a workflow and press Run once."}
          </div>
        ) : (
          <table className="list">
            <thead><tr><th>Status</th><th>Workflow</th><th>Started by</th><th>When</th><th>Took</th><th>Details</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="click" onClick={() => router.push(`/executions/${r.id}`)}>
                  <td className="nw"><span className={`badge ${r.status}`}>{r.status === "success" ? "Succeeded" : r.status === "error" ? "Failed" : r.status}</span></td>
                  <td className="nw"><span className="wf-name">{r.workflowName ?? "(deleted)"}</span></td>
                  <td><span className="tag">{r.trigger}</span></td>
                  <td className="muted nw" title={new Date(r.startedAt).toLocaleString()}>{timeAgo(r.startedAt)}</td>
                  <td className="muted nw">{duration(r.startedAt, r.finishedAt)}</td>
                  <td title={r.error ?? ""} style={{ maxWidth: 0, width: "40%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: r.error ? "#b91c1c" : "var(--muted)", fontSize: 13 }}>
                    {r.error ?? (r.results?.length ? `${r.results.filter((x) => x.status === "success").length} steps done` : "")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
