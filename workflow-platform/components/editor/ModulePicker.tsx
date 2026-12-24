"use client";
import { useEffect, useRef, useState } from "react";
import { CATEGORIES, NODE_DEFS } from "@/lib/nodes/catalog";
import ModuleIcon from "../ModuleIcon";

/** Pop-up list of modules, opened from a "+" bubble or the toolbar. */
export default function ModulePicker({
  onPick, onClose, triggersOnly, noTriggers,
}: { onPick: (type: string) => void; onClose: () => void; triggersOnly?: boolean; noTriggers?: boolean }) {
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const defs = NODE_DEFS.filter(
    (d) => (triggersOnly ? d.isTrigger : noTriggers ? !d.isTrigger : true) && (match(d.label) || match(d.description) || match(d.category)),
  );
  const first = defs[0];

  return (
    <div className="m-overlay" onMouseDown={onClose}>
      <div className="picker" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="picker-search"
          placeholder="Search modules…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && first && onPick(first.type)}
        />
        <div className="picker-body">
          {CATEGORIES.map((cat) => {
            const list = defs.filter((d) => d.category === cat);
            if (!list.length) return null;
            return (
              <div key={cat}>
                <div className="picker-cat">{cat}</div>
                <div className="picker-grid">
                  {list.map((d) => (
                    <button key={d.type} className="picker-item" onClick={() => onPick(d.type)} title={d.description}>
                      <span className="picker-circle" style={{ background: d.color }}><ModuleIcon brand={d.brand} icon={d.icon} /></span>
                      <span className="picker-name">{d.label}</span>
                      <span className="picker-desc">{d.description}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {!defs.length && <p className="muted" style={{ padding: 16 }}>No module matches “{q}”.</p>}
        </div>
      </div>
    </div>
  );
}
