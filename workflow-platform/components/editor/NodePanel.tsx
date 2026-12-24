"use client";
import { NODE_DEF_MAP } from "@/lib/nodes/catalog";
import type { CredentialSummary, NodeSettings, WorkflowNode } from "@/lib/types";
import { RunDetails } from "../RunResult";
import ModuleIcon from "../ModuleIcon";
import FieldInput from "./FieldInput";
import type { FlowData } from "./FlowNode";

interface Props {
  id: string;
  data: FlowData;
  credentials: CredentialSummary[];
  onChange: (patch: Partial<Omit<WorkflowNode, "id" | "position">>) => void;
  onDelete: () => void;
  onClose: () => void;
  tab: "params" | "output";
  onTab: (t: "params" | "output") => void;
}

export default function NodePanel({ id, data, credentials, onChange, onDelete, onClose, tab, onTab: setTab }: Props) {
  const def = NODE_DEF_MAP[data.wf.type];
  if (!def) return null;
  const params = data.wf.params ?? {};
  const settings: NodeSettings = data.wf.settings ?? {};
  const setParam = (k: string, v: any) => onChange({ params: { ...params, [k]: v } });
  const setSetting = (k: keyof NodeSettings, v: any) => onChange({ settings: { ...settings, [k]: v } });
  const visible = def.fields.filter((f) => !f.showIf || f.showIf.values.includes(params[f.showIf.key] ?? def.fields.find((x) => x.key === f.showIf!.key)?.default));
  const inputKeys = Object.keys(data.run?.input?.[0] ?? {});
  const webhookUrl = def.type === "trigger.webhook" && typeof window !== "undefined"
    ? `${window.location.origin}/api/webhook/${String(params.path ?? "").replace(/^\/+/, "")}` : "";

  return (
    <aside className="m-window" key={id}>
      <div className="m-window-head">
        <span className="m-window-icon" style={{ background: def.color }}><ModuleIcon brand={def.brand} icon={def.icon} size="70%" /></span>
        <input className="m-window-name" value={data.wf.name} onChange={(e) => onChange({ name: e.target.value })} title="Rename module" />
        <button className="m-window-x" onClick={onClose} title="Close">✕</button>
      </div>
      <div className="m-window-type">{def.label}</div>
      <div className="tabs">
        <button className={tab === "params" ? "on" : ""} onClick={() => setTab("params")}>Parameters</button>
        <button className={tab === "output" ? "on" : ""} onClick={() => setTab("output")}>
          Output {data.run && <span className={`badge ${data.run.status}`} style={{ marginLeft: 4 }}>{data.run.status}</span>}
        </button>
      </div>
      <div className="body">
        {tab === "params" ? (
          <>
            <p className="muted" style={{ marginTop: 0, fontSize: 12.5 }}>{def.description}</p>
            {webhookUrl && (
              <label className="field">
                <span className="lbl">Webhook URL (works while the workflow is active)</span>
                <div className="copy-row">
                  <input readOnly value={webhookUrl} onFocus={(e) => e.target.select()} />
                  <button className="small" onClick={() => navigator.clipboard?.writeText(webhookUrl)}>Copy</button>
                </div>
              </label>
            )}
            {inputKeys.length > 0 && (
              <>
                <div className="lbl" style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Fields from the last run (click to copy)</div>
                <div className="chips">
                  {inputKeys.map((k) => (
                    <button key={k} className="chip" onClick={() => navigator.clipboard?.writeText(`{{ $json.${k} }}`)}>{`$json.${k}`}</button>
                  ))}
                </div>
              </>
            )}
            {visible.map((f) => (
              <FieldInput key={f.key} field={f} value={params[f.key]} credentials={credentials} onChange={(v) => setParam(f.key, v)} />
            ))}
            {!def.isTrigger && (
              <>
                <div className="section">Settings</div>
                <label className="field">
                  <span className="lbl">Retries on failure</span>
                  <input value={settings.retries ?? 0} onChange={(e) => setSetting("retries", Number(e.target.value) || 0)} />
                </label>
                <label className="check">
                  <input type="checkbox" checked={!!settings.continueOnFail} onChange={(e) => setSetting("continueOnFail", e.target.checked)} />
                  Continue the workflow if this node fails
                </label>
              </>
            )}
            <div className="help" style={{ marginBottom: 14 }}>
              Tip: use <code>{"{{ $json.field }}"}</code> for data from the previous node, <code>{'{{ $node("Name").json.field }}'}</code> for any earlier node, <code>{"{{ $now }}"}</code> for the time.
            </div>
          </>
        ) : data.run ? (
          data.run.status === "skipped" ? <p className="muted">This node did not run (its branch was not taken).</p> : <RunDetails r={data.run} />
        ) : (
          <p className="muted">Run the workflow to see this node&apos;s input and output here.</p>
        )}
      </div>
      <div className="m-window-foot">
        <button className="danger ghost" onClick={onDelete}>Delete module</button>
        <div style={{ flex: 1 }} />
        <button className="primary" onClick={onClose}>OK</button>
      </div>
    </aside>
  );
}
