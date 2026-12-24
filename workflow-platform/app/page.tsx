"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, timeAgo } from "@/components/api";
import Icon from "@/components/Icon";
import ModuleIcon from "@/components/ModuleIcon";
import Switch from "@/components/Switch";
import { NODE_DEF_MAP } from "@/lib/nodes/catalog";
import { DESIGN_TEMPLATES, TEMPLATES, templateGraph, type Template } from "@/lib/templates";
import type { Execution } from "@/lib/types";

interface Row { id: string; name: string; active: boolean; updatedAt: string; nodeCount: number; triggers: string[]; modules: string[] }

const TRIGGER_TEXT: Record<string, { label: string; icon: string }> = {
  schedule: { label: "Schedule", icon: "clock" },
  webhook: { label: "Webhook", icon: "webhook" },
  manual: { label: "Manual", icon: "hand" },
};

/** Overlapping circles showing the apps a workflow uses. */
function Chain({ types, max = 5 }: { types: string[]; max?: number }) {
  const uniq = [...new Set(types)];
  const shown = uniq.slice(0, max);
  return (
    <span className="chain">
      {shown.map((t) => {
        const d = NODE_DEF_MAP[t];
        return (
          <span key={t} className="chain-dot" style={{ background: d?.color ?? "#999" }} title={d?.label}>
            {d ? <ModuleIcon brand={d.brand} icon={d.icon} size="58%" /> : "?"}
          </span>
        );
      })}
      {uniq.length > shown.length && <span className="chain-dot more">+{uniq.length - shown.length}</span>}
    </span>
  );
}

export default function WorkflowsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [runs, setRuns] = useState<Execution[]>([]);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "on" | "off">("all");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => {
    api<Row[]>("/api/workflows").then(setRows).catch((e) => setError(e.message));
    api<Execution[]>("/api/executions").then(setRuns).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  // Last run per workflow + numbers for the last 24 hours.
  const lastRun = useMemo(() => {
    const m = new Map<string, Execution>();
    for (const r of runs) if (!m.has(r.workflowId)) m.set(r.workflowId, r);
    return m;
  }, [runs]);
  const day = runs.filter((r) => Date.now() - new Date(r.startedAt).getTime() < 86400_000);
  const ok = day.filter((r) => r.status === "success").length;
  const failed = day.filter((r) => r.status === "error").length;

  async function create(name = "Untitled workflow", graph?: unknown) {
    setBusy(true);
    try {
      const wf = await api("/api/workflows", { method: "POST", json: { name, graph } });
      router.push(`/workflows/${wf.id}`);
    } catch (e: any) { setError(e.message); setBusy(false); }
  }
  const fromTemplate = (t: Template) => create(t.name, templateGraph(t));
  async function toggle(r: Row, active: boolean) {
    setError("");
    try {
      await api(`/api/workflows/${r.id}`, { method: "PUT", json: { active } });
      load();
    } catch (e: any) { setError(e.message); }
  }
  async function remove(r: Row) {
    if (!confirm(`Delete "${r.name}" and its run history? This cannot be undone.`)) return;
    await api(`/api/workflows/${r.id}`, { method: "DELETE" });
    load();
  }
  async function importFile(file: File) {
    setError("");
    try {
      const data = JSON.parse(await file.text());
      await create(data.name || file.name.replace(/\.json$/, ""), data.graph);
    } catch (e: any) { setError(`Import failed: ${e.message}`); }
  }

  const shown = (rows ?? []).filter(
    (r) => r.name.toLowerCase().includes(q.trim().toLowerCase()) && (filter === "all" || (filter === "on") === r.active),
  );

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Workflows</h1>
          <div className="page-sub">Automate the busywork: connect your apps and let them run on their own.</div>
        </div>
        <div className="spacer" />
        <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        <button onClick={() => fileRef.current?.click()}><Icon name="upload" size={16} /> Import</button>
        <button className="primary" onClick={() => create()} disabled={busy}><Icon name="plus" size={16} /> New workflow</button>
      </div>
      {error && <div className="alert error" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="stats">
        <div className="card stat">
          <div className="stat-label"><Icon name="workflow" size={15} /> Workflows</div>
          <div className="stat-value">{rows?.length ?? "–"}</div>
          <div className="stat-note">{rows ? `${rows.filter((r) => r.active).length} running automatically` : ""}</div>
        </div>
        <div className="card stat">
          <div className="stat-label"><Icon name="activity" size={15} /> Runs today</div>
          <div className="stat-value">{day.length}</div>
          <div className="stat-note">last 24 hours</div>
        </div>
        <div className="card stat">
          <div className="stat-label"><Icon name="check" size={15} /> Succeeded</div>
          <div className="stat-value" style={{ color: day.length ? "var(--ok)" : undefined }}>{day.length ? `${Math.round((ok / day.length) * 100)}%` : "–"}</div>
          <div className="stat-note">{ok} of {day.length} runs</div>
        </div>
        <div className="card stat">
          <div className="stat-label"><Icon name="alert" size={15} /> Failed</div>
          <div className="stat-value" style={{ color: failed ? "var(--err)" : undefined }}>{failed}</div>
          <div className="stat-note">{failed ? <Link href="/executions?status=error">See what went wrong</Link> : "all good"}</div>
        </div>
      </div>

      <div className="section-head">
        <h2>Your workflows</h2>
        <div className="spacer" />
        <div className="search" style={{ width: 240 }}>
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search workflows" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="seg">
          {(["all", "on", "off"] as const).map((f) => (
            <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : f === "on" ? "Active" : "Inactive"}
            </button>
          ))}
        </div>
      </div>
      <div className="card">
        {rows === null ? <div className="empty">Loading…</div> : rows.length === 0 ? (
          <div className="empty">
            <div className="empty-icon"><Icon name="workflow" size={22} /></div>
            <h3>No workflows yet</h3>
            Start from a template below, or build your own with <b>New workflow</b>.
          </div>
        ) : shown.length === 0 ? (
          <div className="empty">No workflow matches your search.</div>
        ) : (
          <table className="list">
            <thead><tr><th>Name</th><th>Apps</th><th>Starts</th><th>Last run</th><th>Active</th><th /></tr></thead>
            <tbody>
              {shown.map((r) => {
                const last = lastRun.get(r.id);
                const trig = TRIGGER_TEXT[r.triggers[0]] ?? { label: r.triggers[0] ?? "—", icon: "zap" };
                return (
                  <tr key={r.id} className="click" onClick={() => router.push(`/workflows/${r.id}`)}>
                    <td>
                      <div className="wf-name">{r.name}</div>
                      <div className="muted" style={{ fontSize: 12.5 }}>{r.nodeCount} steps · edited {timeAgo(r.updatedAt)}</div>
                    </td>
                    <td style={{ width: 180 }}><Chain types={r.modules} /></td>
                    <td><span className="tag"><Icon name={trig.icon} size={13} /> {trig.label}</span></td>
                    <td>
                      {last ? (
                        <span className="row nw" style={{ gap: 8 }}>
                          <span className={`badge ${last.status}`}>{last.status}</span>
                          <span className="muted" style={{ fontSize: 12.5 }}>{timeAgo(last.startedAt)}</span>
                        </span>
                      ) : <span className="muted" style={{ fontSize: 12.5 }}>Never run</span>}
                    </td>
                    <td><Switch on={r.active} onChange={(v) => toggle(r, v)} /></td>
                    <td style={{ textAlign: "right", width: 50 }}>
                      <button className="ghost icon-btn danger" title="Delete workflow" onClick={(e) => { e.stopPropagation(); remove(r); }}>
                        <Icon name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="section-head">
        <h2>Start from a template</h2>
        <span className="muted" style={{ fontSize: 13 }}>Pick one, choose your connections, press Run once.</span>
      </div>
      <div className="tpl-grid">
        {TEMPLATES.map((t) => (
          <button key={t.id} className="tpl" onClick={() => fromTemplate(t)} disabled={busy}>
            <Chain types={t.steps.map((s) => s.type).filter((s) => !s.startsWith("core."))} max={6} />
            <div className="tpl-title">{t.name}</div>
            <div className="tpl-desc">{t.description}</div>
          </button>
        ))}
        <button className="tpl blank" onClick={() => create()} disabled={busy}>
          <Icon name="plus" size={22} />
          Start from scratch
        </button>
      </div>

      <div className="section-head">
        <h2>Graphic design</h2>
        <span className="muted" style={{ fontSize: 13 }}>AI images (Google Gemini or OpenAI) + your brand kit: posts, ads, photo edits.</span>
      </div>
      <div className="tpl-grid">
        {DESIGN_TEMPLATES.map((t) => (
          <button key={t.id} className="tpl" onClick={() => fromTemplate(t)} disabled={busy}>
            <Chain types={t.steps.map((s) => s.type).filter((s) => !s.startsWith("core.") && !s.startsWith("trigger."))} max={6} />
            <div className="tpl-title">{t.name}</div>
            <div className="tpl-desc">{t.description}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
