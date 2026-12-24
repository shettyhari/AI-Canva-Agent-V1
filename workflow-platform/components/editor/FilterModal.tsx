"use client";
import { useState } from "react";
import { OPERATORS } from "@/lib/compare";
import type { EdgeFilter } from "@/lib/types";

/** Set up the condition an item must meet to pass along a connection. */
export default function FilterModal({
  filter, fromName, toName, onSave, onRemoveFilter, onDeleteLink, onClose,
}: {
  filter?: EdgeFilter | null;
  fromName: string;
  toName: string;
  onSave: (f: EdgeFilter) => void;
  onRemoveFilter: () => void;
  onDeleteLink: () => void;
  onClose: () => void;
}) {
  const [f, setF] = useState<EdgeFilter>(filter ?? { label: "", left: "{{ $json. }}", operator: "equals", right: "" });
  const op = OPERATORS.find((o) => o.value === f.operator);
  return (
    <div className="m-overlay" onMouseDown={onClose}>
      <div className="m-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="m-dialog-head" style={{ background: "#7c3aed" }}>
          <span>⏚ Filter</span>
          <span className="m-dialog-sub">{fromName} → {toName}</span>
        </div>
        <div className="m-dialog-body">
          <p className="help" style={{ marginTop: 0 }}>Only items that meet this condition continue to <b>{toName}</b>.</p>
          <label className="field"><span className="lbl">Label</span>
            <input value={f.label ?? ""} placeholder="e.g. Big orders only" onChange={(e) => setF({ ...f, label: e.target.value })} />
          </label>
          <label className="field"><span className="lbl">Value</span>
            <input className="mono-in" value={f.left} onChange={(e) => setF({ ...f, left: e.target.value })} />
            <div className="help">Use an expression, e.g. {"{{ $json.total }}"}</div>
          </label>
          <label className="field"><span className="lbl">Condition</span>
            <select value={f.operator} onChange={(e) => setF({ ...f, operator: e.target.value })}>
              {OPERATORS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          {op?.needsRight && (
            <label className="field"><span className="lbl">Compare to</span>
              <input className="mono-in" value={f.right ?? ""} onChange={(e) => setF({ ...f, right: e.target.value })} />
            </label>
          )}
        </div>
        <div className="m-dialog-foot">
          <button className="danger ghost" onClick={onDeleteLink}>Delete link</button>
          {filter && <button className="ghost" onClick={onRemoveFilter}>Remove filter</button>}
          <div style={{ flex: 1 }} />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onSave(f)}>OK</button>
        </div>
      </div>
    </div>
  );
}
